import { z } from "zod";

export const BUSINESS_IMAGES_BUCKET = "business-images";

/** Shared business image kinds: the logo today, banners for the storefront and More page later. */
export const BUSINESS_IMAGE_KINDS = ["logo", "banner"] as const;
export const businessImageKindSchema = z.enum(BUSINESS_IMAGE_KINDS);
export type BusinessImageKind = z.infer<typeof businessImageKindSchema>;

/** Client-side resize bounds per kind (the server enforces type, signature and the 5 MB size). */
export const BUSINESS_IMAGE_MAX_DIMENSIONS: Record<
  BusinessImageKind,
  { maxWidth: number; maxHeight: number }
> = {
  logo: { maxWidth: 512, maxHeight: 512 },
  banner: { maxWidth: 1600, maxHeight: 800 },
};

/** Object path: `<businessId>/<kind>-<id>.<ext>` (the first segment drives the storage RLS). */
export function buildBusinessImagePath(
  businessId: string,
  kind: BusinessImageKind,
  id: string,
  extension: string,
): string {
  return `${businessId}/${kind}-${id}.${extension}`;
}

/**
 * Extracts the storage path of a business image URL, only when it lives in the business-images
 * bucket under the caller's own folder. Returns null for external, foreign or malformed URLs.
 */
export function extractBusinessImagePath(
  imageUrl: string | null | undefined,
  businessId: string,
): string | null {
  if (!imageUrl) return null;
  let pathname = imageUrl;
  try {
    pathname = new URL(imageUrl).pathname;
  } catch {
    // relative or data URL: handled by the prefix check below
  }
  const prefix = `/${BUSINESS_IMAGES_BUCKET}/${businessId}/`;
  const idx = pathname.indexOf(prefix);
  if (idx === -1) return null;
  const fileName = pathname.slice(idx + prefix.length);
  if (!/^[0-9a-zA-Z._-]+$/.test(fileName) || fileName.includes("..")) return null;
  return `${businessId}/${fileName}`;
}
