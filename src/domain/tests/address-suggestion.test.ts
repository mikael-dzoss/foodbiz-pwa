import { describe, expect, it } from "vitest";
import {
  ADDRESS_SUGGESTION_MAX_QUERY_LENGTH,
  ADDRESS_SUGGESTION_MIN_QUERY_LENGTH,
  addressSuggestionQuerySchema,
  addressSuggestionSchema,
  addressSuggestionsResponseSchema,
  normalizeAddressSuggestionQuery,
} from "../address-suggestion";

describe("address-suggestion domain schema", () => {
  it("accepts trimmed queries between 3 and 200 characters", () => {
    expect(addressSuggestionQuerySchema.parse("  8 rue  ")).toBe("8 rue");
    expect(addressSuggestionQuerySchema.parse("abc")).toBe("abc");
    expect(
      addressSuggestionQuerySchema.parse("a".repeat(ADDRESS_SUGGESTION_MAX_QUERY_LENGTH)),
    ).toBe("a".repeat(ADDRESS_SUGGESTION_MAX_QUERY_LENGTH));
  });

  it("rejects queries shorter than 3 characters after trimming or longer than 200 characters", () => {
    expect(addressSuggestionQuerySchema.safeParse("").success).toBe(false);
    expect(addressSuggestionQuerySchema.safeParse("  ab  ").success).toBe(false);
    expect(
      addressSuggestionQuerySchema.safeParse("a".repeat(ADDRESS_SUGGESTION_MIN_QUERY_LENGTH - 1))
        .success,
    ).toBe(false);
    expect(
      addressSuggestionQuerySchema.safeParse("a".repeat(ADDRESS_SUGGESTION_MAX_QUERY_LENGTH + 1))
        .success,
    ).toBe(false);
  });

  it("normalizes queries for caching by trimming, collapsing whitespace, and lowercasing", () => {
    expect(normalizeAddressSuggestionQuery("  8   Rue de  Londres  Paris ")).toBe(
      "8 rue de londres paris",
    );
  });

  it("validates mapped address suggestions and response payloads", () => {
    const suggestion = addressSuggestionSchema.parse({
      label: "8 Rue de Londres 75009 Paris",
      postcode: "75009",
      city: "Paris",
      lat: 48.876142,
      lng: 2.325983,
    });
    expect(suggestion).toEqual({
      label: "8 Rue de Londres 75009 Paris",
      postcode: "75009",
      city: "Paris",
      lat: 48.876142,
      lng: 2.325983,
    });

    expect(addressSuggestionsResponseSchema.parse({ suggestions: [suggestion] })).toEqual({
      suggestions: [suggestion],
    });

    expect(
      addressSuggestionSchema.safeParse({
        label: "",
        postcode: "75009",
        city: "Paris",
        lat: 48.876142,
        lng: 2.325983,
      }).success,
    ).toBe(false);

    expect(
      addressSuggestionSchema.safeParse({
        label: "8 Rue de Londres 75009 Paris",
        postcode: "75009",
        city: "Paris",
        lat: Number.NaN,
        lng: 2.325983,
      }).success,
    ).toBe(false);
  });
});
