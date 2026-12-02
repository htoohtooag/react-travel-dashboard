import { GoogleGenAI } from '@google/genai';
import { Account, Client, ID, Query, TablesDB } from 'appwrite';
import { data, type ActionFunctionArgs } from 'react-router';
import { appwriteConfig } from '~/appwrite/client';
import { createProduct } from '~/lib/stripe';
import { parseMarkdownToJson, parseTripData } from '~/lib/utils';

export const action = async ({ request }: ActionFunctionArgs) => {
  try {
    const jwt = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!jwt) {
      return data({ message: 'Sign in again before creating a trip.' }, { status: 401 });
    }

    const requestBody = await request.json();
    const { country, numberOfDays, travelStyle, interests, budget, groupType } = requestBody;
    if (!country || !numberOfDays || !travelStyle || !interests || !budget || !groupType) {
      return data({ message: 'Please provide all trip details.' }, { status: 400 });
    }

    const appwriteClient = new Client()
      .setEndpoint(appwriteConfig.endPointUrl)
      .setProject(appwriteConfig.projectId)
      .setJWT(jwt);
    const account = new Account(appwriteClient);
    const tablesDB = new TablesDB(appwriteClient);
    const currentUser = await account.get();

    const profiles = await tablesDB.listRows({
      databaseId: appwriteConfig.databaseId,
      tableId: appwriteConfig.userTableId,
      queries: [Query.equal('accountId', currentUser.$id), Query.limit(1)]
    });
    if (profiles.rows[0]?.status !== 'admin') {
      return data({ message: 'Only an admin can create trips.' }, { status: 403 });
    }

    const geminiApiKey = process.env.GEMINI_API_KEY;
    const model = process.env.GEMINI_API_MODEL;
    const unsplashApiKey = process.env.UNSPLASH_ACCESS_KEY;
    if (!geminiApiKey || !model || !unsplashApiKey || !process.env.STRIPE_SECRET_KEY) {
      return data({ message: 'A required server API key or model setting is missing. Check the server environment.' }, { status: 500 });
    }

    const genAI = new GoogleGenAI({ apiKey: geminiApiKey });
    const prompt = `
        Generate a ${numberOfDays}-day travel itinerary for ${country} based on the following user information:
        Budget: '${budget}'
        Interests: '${interests}'
        TravelStyle: '${travelStyle}'
        GroupType: '${groupType}'
        Return the itinerary and lowest estimated price in a clean, non-markdown JSON format with the following structure:
        {
        "name": "A descriptive title for the trip",
        "description": "A brief description of the trip and its highlights not exceeding 100 words",
        "estimatedPrice": "Lowest average price for the trip in USD, e.g.$price",
        "duration": ${numberOfDays},
        "budget": "${budget}",
        "travelStyle": "${travelStyle}",
        "country": "${country}",
        "interests": ${interests},
        "groupType": "${groupType}",
        "bestTimeToVisit": [
          '🌸 Season (from month to month): reason to visit',
          '☀️ Season (from month to month): reason to visit',
          '🍁 Season (from month to month): reason to visit',
          '❄️ Season (from month to month): reason to visit'
        ],
        "weatherInfo": [
          '☀️ Season: temperature range in Celsius (temperature range in Fahrenheit)',
          '🌦️ Season: temperature range in Celsius (temperature range in Fahrenheit)',
          '🌧️ Season: temperature range in Celsius (temperature range in Fahrenheit)',
          '❄️ Season: temperature range in Celsius (temperature range in Fahrenheit)'
        ],
        "location": {
          "city": "name of the city or region",
          "coordinates": [latitude, longitude],
          "openStreetMap": "link to open street map"
        },
        "itinerary": [
        {
          "day": 1,
          "location": "City/Region Name",
          "activities": [
            {"time": "Morning", "description": "🏰 Visit the local historic castle and enjoy a scenic walk"},
            {"time": "Afternoon", "description": "🖼️ Explore a famous art museum with a guided tour"},
            {"time": "Evening", "description": "🍷 Dine at a rooftop restaurant with local wine"}
          ]
        },
        ...
        ]
    }`;

    const textResult = await genAI.models.generateContent({
      model: model,
      contents: prompt
    });

    if (!textResult || !textResult.text) {
      console.log("Gemini returned empty result");
      return data({ message: 'Gemini returned an empty itinerary.' }, { status: 502 });
    };

    const trip = parseMarkdownToJson(textResult.text) as Trip | null;
    if (!trip || typeof trip.estimatedPrice !== 'string') {
      return data({ message: 'Gemini returned an itinerary in an unexpected format. Try again.' }, { status: 502 });
    }

    let imageUrls: string[] = [];

    try {
      const query = encodeURIComponent(`${country} ${interests} ${travelStyle}`); //. beaches%20%26%20islands 
      const imageResponse = await fetch(
        `https://api.unsplash.com/search/photos?query=${query}&per_page=5&client_id=${unsplashApiKey}`
      );

      if (!imageResponse.ok) {
        console.warn(`Unsplash API failed with status: ${imageResponse.status}`);
        return data({ message: 'Unsplash could not load destination images.' }, { status: 502 });
      }

      const imageData = await imageResponse.json();

      if (imageData.results && Array.isArray(imageData.results)) {
        imageUrls = imageData.results
          .slice(0, 4)
          .map((result: any) => result.urls?.regular)
          .filter((url: unknown): url is string => {
            if (typeof url !== 'string' || url.length > 2000) return false;
            try {
              return new URL(url).protocol === 'https:';
            } catch {
              return false;
            }
          });
      };

    } catch (fetchError) {
      console.error("Network error fetching images", fetchError);
      return data({ message: 'Network error while fetching destination images.' }, { status: 503 });
    }

    if (imageUrls.length === 0) {
      return data({ message: 'Unsplash returned no valid destination images. Please try again.' }, { status: 502 });
    }

    const result = await tablesDB.createRow({
      databaseId: appwriteConfig.databaseId,
      tableId: appwriteConfig.tripTableId,
      rowId: ID.unique(),
      data: {
        tripDetails: JSON.stringify({ ...trip, imageUrls }),
        imageUrls: imageUrls[0],
        userId: currentUser.$id,
      }
    });

    const tripDetail = parseTripData(result.tripDetails);
    if (!tripDetail || typeof tripDetail.estimatedPrice !== 'string') {
      throw new Error('The generated trip could not be read from the database. Please try again.');
    }
    const tripPrice = Number(tripDetail.estimatedPrice.replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(tripPrice) || tripPrice <= 0) {
      throw new Error('Gemini returned an invalid estimated trip price.');
    }
    const paymentLink = await createProduct(
      tripDetail.name, 
      tripDetail.description, 
      imageUrls, 
      tripPrice, 
      result.$id
    ); 
    await tablesDB.updateRow({
      databaseId: appwriteConfig.databaseId, 
      tableId: appwriteConfig.tripTableId,
      rowId: result.$id, 
      data: {
        payment_link: paymentLink.url
      }
    })

    return data({ id: result.$id }, { status: 201 });

  } catch (e) {
    console.error('Error generating travel plan:', e);
    const message = e instanceof Error ? e.message : 'Unexpected error while creating the trip.';
    const status = typeof e === 'object' && e !== null && 'code' in e && (e.code === 401 || e.code === 403)
      ? e.code
      : 500;
    return data({ message }, { status });
  }
}



//=> UnSplash data 
// const imagedatas = await imageResponse.json();
// console.log(imagedatas, "images data from splashs");
// {
//     total: 6534,
//         total_pages: 654,
//             results: [
//                 {
//                     id: 'HH7p4uj4Ka4',
//                     slug: 'a-bird-sitting-on-top-of-a-log-in-the-ocean-HH7p4uj4Ka4',
//                     alternative_slugs: [Object],
//                     created_at: '2023-01-27T08:11:47Z',
//                     updated_at: '2026-01-07T12:59:32Z',
//                     promoted_at: null,
//                     width: 4457,
//                     height: 2770,
//                     color: '#405959',
//                     blur_hash: 'LGCHH5-UIVNaMJtRRiV@009Zxvxt',
//                     description: '@MTT Photography',
//                     alt_description: 'a bird sitting on top of a log in the ocean',
//                     breadcrumbs: [],
//                     urls: [Object],
//                     links: [Object],
//                     likes: 0,
//                     liked_by_user: false,
//                     bookmarked: false,
//                     current_user_collections: [],
//                     sponsorship: null,
//                     topic_submissions: {},
//                     asset_type: 'photo',
//                     user: [Object]
//                 },
//                 {
//                     id: 'd0WliTF-uyU',
//                     slug: 'brown-shore-rocks-with-body-of-water-d0WliTF-uyU',
//                     alternative_slugs: [Object],
//                     created_at: '2017-09-26T04:38:57Z',
//                     updated_at: '2026-01-07T15:34:16Z',
//                     promoted_at: '2017-09-26T10:10:40Z',
//                     width: 4620,
//                     height: 3463,
//                     color: '#595959',
//                     blur_hash: 'LSB}B[D$bas:ysM_oLazD$tRV@Rj',
//                     description: 'There’s not a lot of places where you can expect to see pristine clean water as the beaches in Ngapali. I had the chance to revisit Ngapali, one of the best beaches in Myanmar after roughly 10 years from my last visit and the waters still looked fantastic! Had I not traveled with my drone, I would have only been able to imagine a scene like this.',
//                     alt_description: 'brown shore rocks with body of water',
//                     breadcrumbs: [],
//                     urls: [Object],
//                     links: [Object],
//                     likes: 252,
//                     liked_by_user: false,
//                     bookmarked: false,
//                     current_user_collections: [],
//                     sponsorship: null,
//                     topic_submissions: {},
//                     asset_type: 'photo',
//                     user: [Object]
//                 },
// ................
//             ]
// }

//=> urls format from Unspalsh
// {
//     raw: 'https://images.unsplash.com/photo-1612258000416-4954d59f98c9?ixid=M3w4NTM4ODZ8MHwxfHNlYXJjaHwxfHxNeWFubWFyJTIwUGhvdG9ncmFwaHklMjBTcG90cyUyMEx1eHVyeXxlbnwwfHx8fDE3Njc4MDkzNjR8MA&ixlib=rb-4.1.0',
//     full: 'https://images.unsplash.com/photo-1612258000416-4954d59f98c9?crop=entropy&cs=srgb&fm=jpg&ixid=M3w4NTM4ODZ8MHwxfHNlYXJjaHwxfHxNeWFubWFyJTIwUGhvdG9ncmFwaHklMjBTcG90cyUyMEx1eHVyeXxlbnwwfHx8fDE3Njc4MDkzNjR8MA&ixlib=rb-4.1.0&q=85',
//     regular: 'https://images.unsplash.com/photo-1612258000416-4954d59f98c9?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w4NTM4ODZ8MHwxfHNlYXJjaHwxfHxNeWFubWFyJTIwUGhvdG9ncmFwaHklMjBTcG90cyUyMEx1eHVyeXxlbnwwfHx8fDE3Njc4MDkzNjR8MA&ixlib=rb-4.1.0&q=80&w=1080',
//     small: 'https://images.unsplash.com/photo-1612258000416-4954d59f98c9?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w4NTM4ODZ8MHwxfHNlYXJjaHwxfHxNeWFubWFyJTIwUGhvdG9ncmFwaHklMjBTcG90cyUyMEx1eHVyeXxlbnwwfHx8fDE3Njc4MDkzNjR8MA&ixlib=rb-4.1.0&q=80&w=400',
//     thumb: 'https://images.unsplash.com/photo-1612258000416-4954d59f98c9?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w4NTM4ODZ8MHwxfHNlYXJjaHwxfHxNeWFubWFyJTIwUGhvdG9ncmFwaHklMjBTcG90cyUyMEx1eHVyeXxlbnwwfHx8fDE3Njc4MDkzNjR8MA&ixlib=rb-4.1.0&q=80&w=200',
//     small_s3: 'https://s3.us-west-2.amazonaws.com/images.unsplash.com/small/photo-1612258000416-4954d59f98c9'
//   } urls object from unsplash


// -----------------
// paymentlink after crete the produt {
//   id: 'plink_1Sp1LwHNpUXoOwoDUOpmmjv3',
//   object: 'payment_link',
//   active: true,
//   after_completion: {
//     redirect: {
//       url: 'http://localhost:5173/travel/6965e9fe003c255e2776/success'
//     },
//     type: 'redirect'
//   },
//   allow_promotion_codes: false,
//   application: null,
//   application_fee_amount: null,
//   application_fee_percent: null,
//   automatic_tax: { enabled: false, liability: null },
//   billing_address_collection: 'auto',
//   consent_collection: null,
//   currency: 'usd',
//   custom_fields: [],
//   custom_text: {
//     after_submit: null,
//     shipping_address: null,
//     submit: null,
//     terms_of_service_acceptance: null
//   },
//   customer_creation: 'if_required',
//   inactive_message: null,
//   invoice_creation: {
//     enabled: false,
//     invoice_data: {
//       account_tax_ids: null,
//       custom_fields: null,
//       description: null,
//       footer: null,
//       issuer: null,
//       metadata: {},
//       rendering_options: null
//     }
//   },
//   livemode: false,
//   metadata: { tripId: '6965e9fe003c255e2776' },
//   on_behalf_of: null,
//   payment_intent_data: null,
//   payment_method_collection: 'if_required',
//   payment_method_types: null,
//   phone_number_collection: { enabled: false },
//   restrictions: null,
//   shipping_address_collection: null,
//   shipping_options: [],
//   submit_type: 'auto',
//   subscription_data: null,
//   tax_id_collection: { enabled: false, required: 'never' },
//   transfer_data: null,
//   url: 'https://buy.stripe.com/test_7sY5kD4825zX06B5r38Zq02'
// }
