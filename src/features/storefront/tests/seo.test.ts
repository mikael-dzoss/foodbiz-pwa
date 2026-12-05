import { describe, expect, it } from "vitest";
import {
  buildBusinessJsonLd,
  buildOpeningHoursSpecification,
  buildProductJsonLd,
  buildRobots,
  buildSitemapEntries,
  serializeJsonLd,
} from "../seo";
import type { WeeklyHours } from "@/domain/opening-hours";
import type { StorefrontBusiness } from "@/domain/storefront-business";
import type { StorefrontProduct } from "@/domain/storefront-product";

const O = "https://shop.example";
const empty = { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] } as WeeklyHours;
const business = {
  name: "Chez </script>",
  description: null,
  phone: "+33 1",
  address: "1 rue A",
  logoUrl: null,
} as unknown as StorefrontBusiness;
const product = {
  id: "p1",
  name: "Croissant",
  description: "Buttery",
  price: 250,
  imageUrl: "/images/croissant.jpg",
  stock: 0,
} as unknown as StorefrontProduct;

describe("sitemap and robots", () => {
  it("lists every locale for static and product pages with hreflang", () => {
    const entries = buildSitemapEntries(O, ["p1"]);
    expect(entries.map((e) => e.url)).toEqual([
      `${O}/en`,
      `${O}/fr`,
      `${O}/en/info`,
      `${O}/fr/info`,
      `${O}/en/legal/privacy`,
      `${O}/fr/legal/privacy`,
      `${O}/en/legal/terms`,
      `${O}/fr/legal/terms`,
      `${O}/en/legal/notice`,
      `${O}/fr/legal/notice`,
      `${O}/en/p/p1`,
      `${O}/fr/p/p1`,
    ]);
    const productEntry = entries.find((entry) => entry.url === `${O}/en/p/p1`);
    expect(productEntry?.alternates?.languages).toEqual({
      en: `${O}/en/p/p1`,
      fr: `${O}/fr/p/p1`,
      "x-default": `${O}/en/p/p1`,
    });
  });

  it("disallows private areas and points at the sitemap", () => {
    const robots = buildRobots(O);
    expect(robots.sitemap).toBe(`${O}/sitemap.xml`);
    const rules = robots.rules as { disallow: string[] };
    expect(rules.disallow).toEqual(
      expect.arrayContaining([
        "/manage",
        "/auth",
        "/en/checkout",
        "/fr/track",
        "/en/order",
        "/en/offline",
        "/fr/offline",
      ]),
    );
  });
});

describe("JSON-LD", () => {
  it("maps stored ranges, including overnight, to opens/closes", () => {
    const spec = buildOpeningHoursSpecification({
      ...empty,
      fri: [{ open: "19:00", close: "02:00" }],
      sat: [{ open: "08:00", close: "24:00" }],
    });
    expect(spec).toEqual([
      expect.objectContaining({
        dayOfWeek: "https://schema.org/Friday",
        opens: "19:00",
        closes: "02:00",
      }),
      expect.objectContaining({ dayOfWeek: "https://schema.org/Saturday", closes: "23:59" }),
    ]);
    expect(buildOpeningHoursSpecification(empty)).toBeUndefined();
    expect(buildOpeningHoursSpecification(null)).toBeUndefined();
  });

  it("builds the business and product entities", () => {
    const b = buildBusinessJsonLd({ origin: O, locale: "fr", business, weeklyHours: null });
    expect(b).toMatchObject({ "@type": "Restaurant", telephone: "+33 1", url: `${O}/fr` });
    const p = buildProductJsonLd({ origin: O, locale: "en", product, business });
    expect(p.image).toBe(`${O}/images/croissant.jpg`);
    expect(p.offers).toMatchObject({
      price: "2.50",
      priceCurrency: "EUR",
      availability: "https://schema.org/OutOfStock",
    });
  });

  it("escapes < so a script tag cannot be closed", () => {
    const out = serializeJsonLd({ name: business.name });
    expect(out).not.toContain("<");
    expect(JSON.parse(out).name).toBe(business.name);
  });
});
