import { describe, expect, it } from "vitest";
import {
  deliveryPostcodeAllowlistEntrySchema,
  deliveryPostcodeAllowlistSchema,
  deliveryPostcodeSchema,
  isDeliveryPostcodeAllowed,
} from "../delivery-postcode";

describe("delivery postcode allowlist", () => {
  it("accepts five-digit postcodes and digit prefixes of at least two digits", () => {
    expect(deliveryPostcodeSchema.safeParse("94500").success).toBe(true);
    expect(deliveryPostcodeAllowlistEntrySchema.safeParse("75*").success).toBe(true);
    expect(deliveryPostcodeAllowlistEntrySchema.safeParse("7*").success).toBe(false);
    expect(deliveryPostcodeAllowlistEntrySchema.safeParse("Paris").success).toBe(false);
    expect(
      deliveryPostcodeAllowlistSchema.safeParse(
        Array.from({ length: 101 }, (_, index) => String(10000 + index)),
      ).success,
    ).toBe(false);
  });

  it("normalizes and deduplicates allowlist entries", () => {
    expect(deliveryPostcodeAllowlistSchema.parse([" 75* ", "94500", "75*"])).toEqual([
      "75*",
      "94500",
    ]);
  });

  it("matches exact postcodes or wildcard prefixes and leaves an empty list unrestricted", () => {
    expect(isDeliveryPostcodeAllowed("75001", [])).toBe(true);
    expect(isDeliveryPostcodeAllowed("94500", ["94500"])).toBe(true);
    expect(isDeliveryPostcodeAllowed("75001", ["75*"])).toBe(true);
    expect(isDeliveryPostcodeAllowed("69001", ["94500", "75*"])).toBe(false);
    expect(isDeliveryPostcodeAllowed(undefined, ["75*"])).toBe(false);
  });
});
