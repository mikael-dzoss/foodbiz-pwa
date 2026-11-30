import { z } from "zod";

export const MAX_DELIVERY_POSTCODE_ALLOWLIST_ENTRIES = 100;

export const deliveryPostcodeSchema = z
  .string()
  .trim()
  .regex(/^\d{5}$/, "Postcode must contain exactly 5 digits");

export const deliveryPostcodeAllowlistEntrySchema = z
  .string()
  .trim()
  .regex(/^(?:\d{5}|\d{2,5}\*)$/, "Use a 5-digit postcode or a prefix of 2-5 digits followed by *");

export const deliveryPostcodeAllowlistSchema = z
  .array(deliveryPostcodeAllowlistEntrySchema)
  .max(
    MAX_DELIVERY_POSTCODE_ALLOWLIST_ENTRIES,
    `At most ${MAX_DELIVERY_POSTCODE_ALLOWLIST_ENTRIES} postcode entries are allowed`,
  )
  .transform((entries) => [...new Set(entries)]);

export function isDeliveryPostcodeAllowed(
  postcode: string | null | undefined,
  allowlist: readonly string[] | null | undefined,
): boolean {
  if (!allowlist?.length) return true;
  const parsedPostcode = deliveryPostcodeSchema.safeParse(postcode);
  if (!parsedPostcode.success) return false;
  const value = parsedPostcode.data;
  return allowlist.some((entry) =>
    entry.endsWith("*") ? value.startsWith(entry.slice(0, -1)) : entry === value,
  );
}
