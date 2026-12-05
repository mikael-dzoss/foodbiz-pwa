import "server-only";
import { z } from "zod";
import {
  ADDRESS_SUGGESTIONS_LIMIT,
  addressSuggestionQuerySchema,
  type AddressSuggestion,
} from "@/domain/address-suggestion";

const GEOPLATEFORME_SEARCH_URL = "https://data.geopf.fr/geocodage/search";
const GEOPLATEFORME_TIMEOUT_MS = 3_000;

const geoplateformeFeatureSchema = z.object({
  type: z.literal("Feature"),
  geometry: z.object({
    type: z.literal("Point"),
    coordinates: z.array(z.number().finite()).min(2),
  }),
  properties: z.object({
    label: z.string().trim().min(1),
    postcode: z.string().trim().optional().default(""),
    city: z.string().trim().optional().default(""),
  }),
});

const geoplateformeResponseSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(geoplateformeFeatureSchema),
});

async function queryGeoplateforme(text: string, limit: number): Promise<AddressSuggestion[]> {
  const parsedQuery = addressSuggestionQuerySchema.safeParse(text);
  if (!parsedQuery.success) {
    throw new Error("Invalid address query");
  }

  const url = new URL(GEOPLATEFORME_SEARCH_URL);
  url.searchParams.set("q", parsedQuery.data);
  url.searchParams.set("autocomplete", "1");
  url.searchParams.set("index", "address");
  url.searchParams.set("limit", String(limit));

  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort(new DOMException("Geocoding request timed out", "TimeoutError"));
  }, GEOPLATEFORME_TIMEOUT_MS);

  try {
    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { Accept: "application/geo+json, application/json" },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Geocoding upstream error: HTTP ${response.status}`);
    }

    const rawJson: unknown = await response.json();
    const parsed = geoplateformeResponseSchema.safeParse(rawJson);
    if (!parsed.success) {
      throw new Error("Geocoding upstream returned an invalid payload");
    }

    return parsed.data.features.slice(0, limit).map((feature) => ({
      label: feature.properties.label,
      postcode: feature.properties.postcode,
      city: feature.properties.city,
      lat: feature.geometry.coordinates[1]!,
      lng: feature.geometry.coordinates[0]!,
    }));
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Queries IGN Géoplateforme for up to 5 French address suggestions.
 * Throws on invalid input, upstream error, timeout, or malformed payload.
 */
export async function searchAddressSuggestions(text: string): Promise<AddressSuggestion[]> {
  return queryGeoplateforme(text, ADDRESS_SUGGESTIONS_LIMIT);
}

/**
 * Geocodes a single address string via IGN Géoplateforme (`limit=1`).
 * Throws on upstream failure, timeout, or invalid payload so callers caching
 * results do not persist transient outages. Returns `null` if no match exists.
 */
export async function geocodeAddress(text: string): Promise<AddressSuggestion | null> {
  const results = await queryGeoplateforme(text, 1);
  return results[0] ?? null;
}
