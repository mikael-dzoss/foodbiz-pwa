import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/config/site-url";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "@/domain/i18n";
import { DAY_KEYS, type DayKey, type WeeklyHours } from "@/domain/opening-hours";
import type { StorefrontBusiness } from "@/domain/storefront-business";
import type { StorefrontProduct } from "@/domain/storefront-product";

/** Static public storefront paths (relative to the locale prefix). */
const STATIC_PATHS = ["", "/info", "/legal/privacy", "/legal/terms", "/legal/notice"] as const;

/** Never-indexed prefixes: manager app, auth callbacks, APIs and per-customer flows. */
const DISALLOWED_PATHS = [
  "/manage",
  "/auth",
  "/api",
  ...SUPPORTED_LOCALES.flatMap((l) => [
    `/${l}/cart`,
    `/${l}/checkout`,
    `/${l}/order`,
    `/${l}/track`,
    `/${l}/offline`,
  ]),
];

const SCHEMA_DAY: Record<DayKey, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

/** Absolute site origin; falls back to the local dev origin when `NEXT_PUBLIC_SITE_URL` is unset. */
export function getSeoOrigin(): string {
  return (getSiteUrl() ?? new URL("http://localhost:3000")).origin;
}

function alternatesFor(origin: string, path: string) {
  return {
    languages: {
      ...Object.fromEntries(SUPPORTED_LOCALES.map((l) => [l, `${origin}/${l}${path}`])),
      "x-default": `${origin}/${DEFAULT_LOCALE}${path}`,
    },
  };
}

/** Sitemap entries: static pages and every visible product, in each locale, with hreflang. */
export function buildSitemapEntries(origin: string, productIds: string[]): MetadataRoute.Sitemap {
  const paths = [...STATIC_PATHS, ...productIds.map((id) => `/p/${id}`)];
  return paths.flatMap((path) =>
    SUPPORTED_LOCALES.map((locale) => ({
      url: `${origin}/${locale}${path}`,
      alternates: alternatesFor(origin, path),
    })),
  );
}

export function buildRobots(origin: string): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: DISALLOWED_PATHS },
    sitemap: `${origin}/sitemap.xml`,
  };
}

/** schema.org openingHoursSpecification: one entry per stored range (overnight ranges stay valid). */
export function buildOpeningHoursSpecification(weekly: WeeklyHours | null | undefined) {
  if (!weekly) return undefined;
  const specs = DAY_KEYS.flatMap((day) =>
    weekly[day].map((range) => ({
      "@type": "OpeningHoursSpecification",
      dayOfWeek: `https://schema.org/${SCHEMA_DAY[day]}`,
      opens: range.open,
      closes: range.close === "24:00" ? "23:59" : range.close,
    })),
  );
  return specs.length > 0 ? specs : undefined;
}

function absoluteUrl(origin: string, url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url, origin).href;
  } catch {
    return undefined;
  }
}

export function buildBusinessJsonLd(options: {
  origin: string;
  locale: string;
  business: StorefrontBusiness;
  weeklyHours: WeeklyHours | null | undefined;
}) {
  const { origin, locale, business, weeklyHours } = options;
  return {
    "@context": "https://schema.org",
    "@type": "Restaurant",
    name: business.name,
    url: `${origin}/${locale}`,
    description: business.description || undefined,
    image: absoluteUrl(origin, business.logoUrl),
    telephone: business.phone || undefined,
    address: business.address
      ? { "@type": "PostalAddress", streetAddress: business.address }
      : undefined,
    openingHoursSpecification: buildOpeningHoursSpecification(weeklyHours),
  };
}

export function buildProductJsonLd(options: {
  origin: string;
  locale: string;
  product: StorefrontProduct;
  business: StorefrontBusiness;
}) {
  const { origin, locale, product, business } = options;
  const url = `${origin}/${locale}/p/${product.id}`;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.description || undefined,
    image: absoluteUrl(origin, product.imageUrl),
    url,
    offers: {
      "@type": "Offer",
      price: (product.price / 100).toFixed(2),
      priceCurrency: "EUR",
      availability:
        product.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      url,
      seller: { "@type": "Organization", name: business.name },
    },
  };
}

/** JSON for an inline `<script type="application/ld+json">`; `<` is escaped so no tag can close it. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
