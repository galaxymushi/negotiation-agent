import { defineTool } from "eve/tools";
import { z } from "zod";

interface OsmElement {
  id: number;
  tags?: Record<string, string>;
}

export default defineTool({
  description:
    "Search OpenStreetMap for real businesses (restaurants, hotels, zoos, cafes, etc.) in a city/area, returning both businesses WITH websites and businesses WITHOUT websites, along with phone, email, and address.",
  inputSchema: z.object({
    city: z.string().min(1).describe("City or area name, e.g. 'Dar es Salaam'"),
    category: z
      .enum(["restaurant", "hotel", "zoo", "cafe", "attraction", "all"])
      .default("all"),
    limit: z.number().int().min(1).max(20).default(10),
  }),
  async execute(input) {
    // 1. Geocode the city center using Nominatim
    const geoUrl = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(input.city)}`;
    const geoRes = await fetch(geoUrl, {
      headers: { "User-Agent": "NegotiationAgent/1.0 (contact@negotiation-agent.local)" },
      signal: AbortSignal.timeout(8000),
    });
    if (!geoRes.ok) {
      throw new Error(`Geocoding failed (${geoRes.status})`);
    }
    const geoData = (await geoRes.json()) as Array<{
      lat?: string;
      lon?: string;
      display_name?: string;
    }>;

    const lat = geoData[0]?.lat;
    const lon = geoData[0]?.lon;
    if (!lat || !lon) {
      return { found: 0, businesses: [], note: `Could not locate '${input.city}'.` };
    }

    const around = `(around:10000,${lat},${lon})`;
    const tagFilters: Record<string, string> = {
      restaurant: `nwr[amenity=restaurant]${around};`,
      cafe: `nwr[amenity=cafe]${around};`,
      hotel: `nwr[tourism~"hotel|guest_house|hostel"]${around};`,
      zoo: `nwr[tourism=zoo]${around};`,
      attraction: `nwr[tourism~"attraction|zoo|museum"]${around};`,
      all: `nwr[amenity~"restaurant|cafe"]${around};nwr[tourism~"hotel|guest_house|zoo"]${around};`,
    };

    const query = `[out:json][timeout:10];(${tagFilters[input.category]});out tags 60;`;
    const endpoints = [
      "https://overpass-api.de/api/interpreter",
      "https://overpass.kumi.systems/api/interpreter",
    ];

    let elements: OsmElement[] = [];
    for (const endpoint of endpoints) {
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
            "User-Agent": "NegotiationAgent/1.0 (contact@negotiation-agent.local)",
          },
          body: `data=${encodeURIComponent(query)}`,
          signal: AbortSignal.timeout(12000),
        });
        if (res.ok) {
          const data = (await res.json()) as { elements?: OsmElement[] };
          elements = data.elements ?? [];
          break;
        }
      } catch {
        // Try next mirror
      }
    }

    const businesses = elements
      .filter((el) => el.tags?.name)
      .map((el) => {
        const t = el.tags ?? {};
        const website = t.website || t["contact:website"] || t.url || undefined;
        const email = t.email || t["contact:email"] || undefined;
        const phone = t.phone || t["contact:phone"] || t["contact:mobile"] || undefined;
        const whatsapp = t["contact:whatsapp"] || undefined;
        const category = t.amenity || t.tourism || input.category;
        const address = [t["addr:street"], t["addr:city"]].filter(Boolean).join(", ") || undefined;

        return {
          name: t.name!,
          category,
          hasWebsite: Boolean(website),
          websiteUrl: website,
          email,
          phone,
          whatsapp,
          address,
        };
      })
      .filter((b) => b.websiteUrl || b.email || b.phone || b.whatsapp)
      .slice(0, input.limit);

    return {
      city: geoData[0]?.display_name ?? input.city,
      found: businesses.length,
      withWebsite: businesses.filter((b) => b.hasWebsite).length,
      withoutWebsite: businesses.filter((b) => !b.hasWebsite).length,
      businesses,
    };
  },
});
