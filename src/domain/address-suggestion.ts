import { z } from "zod";

export const ADDRESS_SUGGESTION_MIN_QUERY_LENGTH = 3;
export const ADDRESS_SUGGESTION_MAX_QUERY_LENGTH = 200;
export const ADDRESS_SUGGESTIONS_LIMIT = 5;

/** Per-IP budget for `/api/address-suggestions` (cheap first layer against scraping). */
export const ADDRESS_SUGGESTIONS_RATE_LIMIT_MAX_REQUESTS = 30;
export const ADDRESS_SUGGESTIONS_RATE_LIMIT_WINDOW_MS = 60 * 1000;

export const addressSuggestionQuerySchema = z
  .string()
  .trim()
  .min(
    ADDRESS_SUGGESTION_MIN_QUERY_LENGTH,
    `Query must be at least ${ADDRESS_SUGGESTION_MIN_QUERY_LENGTH} characters`,
  )
  .max(
    ADDRESS_SUGGESTION_MAX_QUERY_LENGTH,
    `Query must be at most ${ADDRESS_SUGGESTION_MAX_QUERY_LENGTH} characters`,
  );

export type AddressSuggestionQuery = z.infer<typeof addressSuggestionQuerySchema>;

export const addressSuggestionSchema = z.object({
  label: z.string().trim().min(1),
  postcode: z.string().trim(),
  city: z.string().trim(),
  lat: z.number().finite(),
  lng: z.number().finite(),
});

export type AddressSuggestion = z.infer<typeof addressSuggestionSchema>;

export const addressSuggestionsResponseSchema = z.object({
  suggestions: z.array(addressSuggestionSchema),
});

export type AddressSuggestionsResponse = z.infer<typeof addressSuggestionsResponseSchema>;

/** Normalizes a validated query string into a stable cache key. */
export function normalizeAddressSuggestionQuery(query: string): string {
  return query.trim().replace(/\s+/g, " ").toLowerCase();
}
