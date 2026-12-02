import { ButtonComponent } from "@syncfusion/ej2-react-buttons";
import { ComboBoxComponent } from "@syncfusion/ej2-react-dropdowns";
import { LayerDirective, LayersDirective, MapsComponent } from "@syncfusion/ej2-react-maps";
import { Header } from "components";
import { comboBoxItems, selectItems } from "~/constants";
import { world_map } from "~/constants/world_map";
import { cn, formatKey, parseMarkdownToJson } from "~/lib/utils";
import type { Route } from "./+types/create-trip";
import { useState, type FormEvent } from "react";
import { account } from "~/appwrite/client";
import { useNavigate } from "react-router";
import toast from "react-hot-toast";

export const loader = async () => {
    const apiKey = process.env.RESTCOUNTRIES_API_KEY;
    if (!apiKey) {
        throw new Response("Set RESTCOUNTRIES_API_KEY in your server environment to load countries.", { status: 500 });
    }

    const countries: any[] = [];
    let offset = 0;

    while (true) {
        const url = new URL("https://api.restcountries.com/countries/v5");
        url.searchParams.set(
            "response_fields",
            "names.common,flag.emoji,coordinates.lat,coordinates.lng,links.open_street_maps"
        );
        url.searchParams.set("limit", "100");
        url.searchParams.set("offset", String(offset));

        const response = await fetch(url, {
            headers: { Authorization: `Bearer ${apiKey}` }
        });
        const result = await response.json();
        const page = result?.data?.objects;

        if (!response.ok || !Array.isArray(page)) {
            const message = result?.errors?.[0]?.message ?? `Country lookup failed with status ${response.status}.`;
            throw new Response(message, { status: 502 });
        }

        countries.push(...page);
        if (!result.data.meta?.more || page.length === 0) break;
        offset += page.length;
    }

    return countries
        .filter((country) => typeof country.names?.common === "string")
        .map((country) => ({
            name: `${country.flag?.emoji ?? ""} ${country.names.common}`.trim(),
            coordinates: [country.coordinates?.lat ?? 0, country.coordinates?.lng ?? 0],
            value: country.names.common,
            openStreetMap: country.links?.open_street_maps
        }));
}

const CreateTrips = ({ loaderData }: Route.ComponentProps) => {
    const navigate = useNavigate();
    const countries = loaderData as Country[];
    const [formData, setFormData] = useState<TripFormData>({
        country: countries[0]?.name || "",
        travelStyle: "",
        interest: "",
        budget: "",
        duration: 0,
        groupType: ""
    });

    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState<boolean>(false);

    const countryData = countries.map(country => ({
        text: country.name,
        value: country.value
    }));

    const mapData = [
        {
            country: formData.country,
            color: "#EA382E",
            coordinates: countries.find((c: Country) => c.name === formData.country)?.coordinates || []
        }
    ];


    const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        setLoading(true);
        if (!formData.country || !formData.travelStyle || !formData.interest || !formData.budget || !formData.duration || !formData.groupType) {
            setError("Please provide values for all fileds");
            toast.error("Please provide values fro all fields.")
            setLoading(false);
            return;
        };

        if (formData.duration < 1 || formData.duration > 10) {
            setError('Duration must be between 1 and 10 days');
            toast.error("Duration must be between 1 and 10 days");
            setLoading(false);
            return;
        };

        let jwt: string;
        try {
            const user = await account.get();
            if (!user.$id) {
                toast.error("Please sign in again.");
                setLoading(false);
                return;
            }
            jwt = (await account.createJWT()).jwt;
        } catch (error) {
            toast.error("Please sign in again.");
            console.error('Could not create an Appwrite session token:', error);
            setLoading(false);
            return;
        }

        try {
            const response = await fetch('/api/create-trip', {
                method: "POST",
                headers: {
                    'Content-Type': "application/json",
                    Authorization: `Bearer ${jwt}`
                },
                body: JSON.stringify({
                    country: formData.country,
                    numberOfDays: formData.duration,
                    travelStyle: formData.travelStyle,
                    interests: formData.interest,
                    budget: formData.budget,
                    groupType: formData.groupType
                })
            });
            const responseText = await response.text();
            let result: CreateTripResponse;
            try {
                result = JSON.parse(responseText) as CreateTripResponse;
            } catch {
                result = {
                    status: response.status,
                    message: responseText || "The server returned an empty response."
                };
            }
            if (!response.ok) {
                toast.error(result.message || "Failed to create trip");
                setLoading(false);
                return;
            };
            if (result.id) {
                toast.success("Trip created successfully!");
                navigate(`/trips/${result.id}`);
            } else {
                throw new Error("Invalid response from server");
            };
        } catch (e) {
            console.error("Error generating trip", e);
            toast.error("Someting went wrong. Please check your connection or try again later");
        } finally {
            setLoading(false);
        }
    }

    const handleChange = (key: keyof TripFormData, value: string | number) => {
        setFormData({ ...formData, [key]: value })
    }




    return (
        <main className="flex flex-col gap-10 pb-20 wrapper">
            <Header title="Add a New Trip" description="View and edit AI Generated travel plans" />

            <section className="mt-2.5 wrapper-md">
                <form className="trip-form" onSubmit={handleSubmit}>
                    <div>
                        <label htmlFor="country">
                            Country
                        </label>
                        <ComboBoxComponent
                            id="country"
                            dataSource={countryData}
                            // maps the appropriate column to fields property
                            fields={{ text: 'text', value: 'value' }}
                            placeholder="Select a Country"
                            className="combo-box"
                            change={(e: { value: string | undefined }) => {
                                if (e.value) {
                                    handleChange('country', e.value)
                                }
                            }}
                            allowFiltering
                            filtering={(e) => {
                                // console.log(e)
                                const query = e.text.toLowerCase();
                                e.updateData(
                                    countries.filter(country =>
                                        country.name.toLowerCase().includes(query))
                                        .map(country => ({
                                            text: country.name,
                                            value: country.value
                                        }))
                                );
                            }}
                        />
                    </div>

                    <div>
                        <label htmlFor="duration">Duration</label>
                        <input
                            id="duration"
                            name="duration"
                            type="number"
                            min={1}
                            step={1}
                            placeholder="Enter a number of days"
                            className="form-input placeholder:text-gray-100"
                            onChange={(e) => handleChange('duration', Number(e.target.value))}
                        />
                    </div>

                    {selectItems.map((key) => (
                        <div key={key}>
                            <label htmlFor={key}>{formatKey(key)}</label>
                            {/* //. comboBox is like select box in taht we can also type and search like country city seleecct box  */}
                            <ComboBoxComponent
                                id={key}
                                dataSource={comboBoxItems[key].map((item) => ({
                                    text: item,
                                    value: item,
                                }))}
                                fields={{ text: 'text', value: 'value' }}
                                placeholder={`Select ${formatKey(key)}`}
                                change={(e: { value: string | undefined }) => {
                                    if (e.value) {
                                        handleChange(key, e.value)
                                    }
                                }}
                                allowFiltering
                                filtering={(e) => {
                                    const query = e.text.toLowerCase();
                                    e.updateData(
                                        comboBoxItems[key]
                                            .filter((item) => item.toLowerCase().includes(query))
                                            .map(((item) => ({
                                                text: item,
                                                value: item,
                                            }))))
                                }}
                                className="combo-box"
                            />
                        </div>
                    ))}

                    <div>
                        <label htmlFor="location">
                            Location on the world map
                        </label>
                        <MapsComponent>
                            <LayersDirective>
                                <LayerDirective
                                    shapeData={world_map}
                                    dataSource={mapData}
                                    shapePropertyPath="name"
                                    shapeDataPath="country"
                                    shapeSettings={{ colorValuePath: "color", fill: "#E5E5E5" }}
                                />
                            </LayersDirective>
                        </MapsComponent>
                    </div>

                    <div className="bg-gray-200 h-px w-full" />

                    {error && (
                        <div className="error">
                            <p>{error}</p>
                        </div>
                    )}
                    <footer className="px-6 w-full">
                        <ButtonComponent type="submit"
                            className="button-class !h-12 !w-full" disabled={loading}
                        >
                            <img src={`/assets/icons/${loading ? 'loader.svg' : 'magic-star.svg'}`} className={cn("size-5", { 'animate-spin': loading })} />
                            <span className="p-16-semibold text-white">
                                {loading ? 'Generating...' : 'Generate Trip'}
                            </span>
                        </ButtonComponent>
                    </footer>
                </form>
            </section>
        </main>
    )
}

export default CreateTrips
