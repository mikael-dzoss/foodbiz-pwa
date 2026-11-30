import { z } from "zod";
import { parseProductImageDataUrl } from "./product-image";

export const BUSINESS_IMAGES_BUCKET = "business-images";
export const BUSINESS_IMAGES_PUBLIC_PATH_PREFIX = `/storage/v1/object/public/${BUSINESS_IMAGES_BUCKET}/`;
export const MAX_BUSINESS_IMAGE_URL_LENGTH = 2048;
/** Base64 ceiling for a 5 MB raster image in mock mode (no Supabase Storage server). */
export const MAX_BUSINESS_IMAGE_DATA_URL_LENGTH = 7_000_000;
/**
 * Default storage base URL allowed when `DATA_SOURCE === "mock"` (no Supabase env required).
 * In mock mode, `NEXT_PUBLIC_SUPABASE_URL` is used if configured, otherwise this local default.
 */
export const MOCK_BUSINESS_IMAGES_BASE_URL = "http://127.0.0.1:54321";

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
 * Extracts `<businessId>/<fileName>` from a business image public URL only when:
 * - its scheme + origin exactly match `publicBaseUrl`,
 * - its path starts directly with `/storage/v1/object/public/business-images/<businessId>/`
 *   (no substring match, no traversal, no encoded segments, no query/fragment/credentials),
 * - `<fileName>` is a single safe filename segment, and
 * - when `kind` is given, `<fileName>` starts with `<kind>-` (so a logo URL can't be saved as a
 *   banner, or vice versa, which would let clearing one field delete the other's storage object).
 *
 * Returns null for any external, foreign-business, relative, `javascript:`/`data:`, or malformed URL.
 */
export function extractBusinessImagePath(
  imageUrl: string | null | undefined,
  businessId: string,
  publicBaseUrl: string | null | undefined,
  kind?: BusinessImageKind,
): string | null {
  if (!imageUrl || !businessId || !publicBaseUrl) return null;
  if (imageUrl.length > MAX_BUSINESS_IMAGE_URL_LENGTH) return null;
  if (!/^[0-9a-zA-Z-]+$/.test(businessId)) return null;
  if (imageUrl.includes("?") || imageUrl.includes("#") || imageUrl.includes("\\")) return null;

  let base: URL;
  let candidate: URL;
  try {
    base = new URL(publicBaseUrl.trim());
    candidate = new URL(imageUrl);
  } catch {
    return null;
  }

  if (base.protocol !== "https:" && base.protocol !== "http:") return null;
  if (candidate.protocol !== base.protocol || candidate.origin !== base.origin) return null;
  if (candidate.username !== "" || candidate.password !== "") return null;
  if (candidate.search !== "" || candidate.hash !== "") return null;

  const basePath = base.pathname.replace(/\/+$/, "");
  const expectedPathPrefix = `${basePath}${BUSINESS_IMAGES_PUBLIC_PATH_PREFIX}${businessId}/`;
  const expectedRawPrefix = `${base.origin}${expectedPathPrefix}`;

  // Check raw string prefix before URL normalization so `/<other>/../<businessId>/x` is rejected.
  if (!imageUrl.startsWith(expectedRawPrefix)) return null;
  const fileName = imageUrl.slice(expectedRawPrefix.length);
  if (!fileName || fileName === "." || fileName === ".." || fileName.includes("..")) return null;
  if (!/^[0-9a-zA-Z._-]+$/.test(fileName)) return null;
  if (candidate.pathname !== `${expectedPathPrefix}${fileName}`) return null;
  if (kind && !fileName.startsWith(`${kind}-`)) return null;

  return `${businessId}/${fileName}`;
}

/**
 * Returns true iff `url` is a valid public URL in the `business-images` bucket under
 * `businessId`'s own folder on `publicBaseUrl` (and, when `kind` is given, matching that kind's
 * filename prefix).
 */
export function isOwnBusinessImageUrl(
  url: string | null | undefined,
  businessId: string,
  publicBaseUrl: string | null | undefined,
  kind?: BusinessImageKind,
): boolean {
  return extractBusinessImagePath(url, businessId, publicBaseUrl, kind) !== null;
}

/**
 * Shared validator for business image URLs at write validation and public render boundaries
 * (storefront header, OG image, JSON-LD). Returns the trimmed URL iff it is an own-business
 * public URL on `publicBaseUrl` matching `kind`'s filename prefix, or (when `allowMockDataUrl` is
 * true) a validated raster image data URL; otherwise returns `null`.
 */
function sanitizeBusinessImageUrlForKind(
  imageUrl: string | null | undefined,
  kind: BusinessImageKind,
  options: {
    businessId: string;
    publicBaseUrl: string | null | undefined;
    allowMockDataUrl?: boolean;
  },
): string | null {
  const trimmed = imageUrl?.trim();
  if (!trimmed) return null;
  if (isOwnBusinessImageUrl(trimmed, options.businessId, options.publicBaseUrl, kind)) {
    return trimmed;
  }
  if (options.allowMockDataUrl && parseProductImageDataUrl(trimmed).ok) {
    return trimmed;
  }
  return null;
}

/** Logo-specific wrapper; rejects a banner's `banner-*` object even if it's in the same folder. */
export function sanitizeBusinessLogoUrl(
  logoUrl: string | null | undefined,
  options: {
    businessId: string;
    publicBaseUrl: string | null | undefined;
    allowMockDataUrl?: boolean;
  },
): string | null {
  return sanitizeBusinessImageUrlForKind(logoUrl, "logo", options);
}

/** Banner-specific wrapper; rejects a logo's `logo-*` object even if it's in the same folder. */
export function sanitizeBusinessBannerUrl(
  bannerUrl: string | null | undefined,
  options: {
    businessId: string;
    publicBaseUrl: string | null | undefined;
    allowMockDataUrl?: boolean;
  },
): string | null {
  return sanitizeBusinessImageUrlForKind(bannerUrl, "banner", options);
}
