# AI Travel Trip Planner

Tourvisto is a travel planning app where visitors can browse trips and administrators can generate new itineraries with AI.

**Live demo:** <https://react-travel-dashboard.vercel.app>

## Features

- Browse trips and view itinerary details.
- Sign in with Google through Appwrite.
- Admin dashboard for users, trips, and trip creation.
- Generate itineraries with Google Gemini and find destination images with Unsplash.
- Create Stripe payment links for generated trips.

Trip editing and deletion are not implemented.

## Tech stack

- React 19, TypeScript, Vite, and React Router 7
- Appwrite authentication and TablesDB
- Google Gemini, Unsplash, and REST Countries APIs
- Stripe payment links
- Syncfusion components and Sentry

## Requirements

- Node.js **20.19 or newer in the 20.x line**, or **22.12 or newer**. The locked Vite version requires one of these ranges.
- npm, which is included with Node.js.
- Access to an Appwrite project and API credentials for the services you want to use.

## Run locally

```bash
git clone <repository-url>
cd <repository-folder>
npm ci
```

Copy `.env.example` to `.env`, then fill in the values for your Appwrite project and any external services you plan to use. Keep `.env` private; do not commit or send it in a public project submission.

```bash
# macOS / Linux
cp .env.example .env

# Windows PowerShell
Copy-Item .env.example .env
```

Start the development server:

```bash
npm run dev
```

Open the local URL printed in the terminal (usually `http://localhost:5173`). Set `VITE_BASE_URL` to that same origin.

### Available scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server. |
| `npm run build` | Create a production build. |
| `npm run start` | Serve the production build; run `npm run build` first. |
| `npm run typecheck` | Generate React Router types and run TypeScript checks. |

## Environment variables

Use `.env.example` as the complete template. Values beginning with `VITE_` are included in browser code, so they must never contain private API keys. The server-only keys below should stay on the server or in your hosting provider's secret settings.

| Variable | Required for | Notes |
| --- | --- | --- |
| `VITE_BASE_URL` | Sign-in redirects and Stripe return URL | Local: `http://localhost:5173`. For deployment, use the app's public origin. |
| `VITE_SYNCFUSION_LICENSE_KEY` | Syncfusion UI | Add the license key for your Syncfusion account. |
| `VITE_APPWRITE_ENDPOINT` | Appwrite | Endpoint for your Appwrite region, usually ending in `/v1`. |
| `VITE_APPWRITE_PROJECT_ID` | Appwrite | Project ID from the Appwrite console. This is a public project identifier, not an API key. |
| `VITE_APPWRITE_DATABASE_ID` | Appwrite | ID of the existing database used by the app. |
| `VITE_APPWRITE_USERS_TABLE_ID` | Appwrite | ID of the users table. It needs the fields used by the app, including `accountId`, `email`, `name`, `imageUrl`, `joinedAt`, and `status`. |
| `VITE_APPWRITE_TRIPS_TABLE_ID` | Appwrite | ID of the trips table. It needs the fields used by the app, including `tripDetails`, `imageUrls`, `userId`, and `payment_link`. |
| `RESTCOUNTRIES_API_KEY` | Admin trip creation form | Server-side API key used to load the country list. |
| `GEMINI_API_KEY` | Admin trip creation | Server-side Google Gemini API key. Calls may use your provider quota or incur charges. |
| `GEMINI_API_MODEL` | Admin trip creation | A Gemini model name available to your API key. |
| `UNSPLASH_ACCESS_KEY` | Admin trip creation | Server-side Unsplash access key used to fetch destination images. |
| `STRIPE_SECRET_KEY` | Admin trip creation | Server-side Stripe secret key. The app creates Stripe products, prices, and payment links for generated trips. Use a test key while developing. |
| `SENTRY_AUTH_TOKEN` | Optional build-time source map upload | Server-side Sentry token. Leave blank if source map upload is not configured. |
| `VITE_APPWRITE_PROJECT_NAME` | Not currently used | Included in the template to match existing local configuration; current source reads the project ID instead. |
| `UNSPLASH_SECRET_KEY` | Not currently used | Included to match existing local configuration; current source uses `UNSPLASH_ACCESS_KEY`. |

Appwrite's endpoint, project ID, and table IDs are client configuration. Do not add an Appwrite API key to `VITE_` variables. This app authenticates users with Appwrite and checks their profile role when creating trips.

### Appwrite setup

The Appwrite project must have Google sign-in enabled, an allowed web platform for each origin you use (for example, `localhost` and the deployed domain), and a database with the users and trips tables above. Set the matching IDs in `.env`. This repository does not provision the Appwrite project or database tables.

For a deployed build, set the `VITE_` values in the hosting provider before building, and provide the server-only keys to the server environment. Rebuild and redeploy after changing `VITE_` values.

## Testing the app

For a quick review, open the live demo and browse the public trip pages. Google sign-in uses the configured Appwrite project; a first sign-in can add a user record to that project's users table. Use your own Google account and avoid sharing its password or your Google credentials.

Admin trip creation requires that the signed-in user's row in the Appwrite users table has `status` set to `admin`. To let a reviewer test the admin dashboard, have them sign in with their own Google account first, then the project owner can change that user's row to `admin` in Appwrite. Remove the admin role after the review if it is no longer needed. The server checks this role before creating a trip.

Creating a trip writes to the connected trips table and calls Gemini and Unsplash. It also creates Stripe catalog objects and a payment link. For admin testing, use a separate test project and Stripe test key when possible, since trip records and provider usage are real for the configured services.

## Deployment

This project can be deployed to a host that supports the React Router server build. Configure all required environment variables in the host, set `VITE_BASE_URL` to the public app URL, and make sure that URL is an allowed Appwrite web platform. Build with `npm run build`; start with `npm run start` if the host expects the app to serve itself.

## License

No `LICENSE` file is included. Confirm the intended license before reusing or redistributing the project.
