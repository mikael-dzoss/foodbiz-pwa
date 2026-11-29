import type { MetadataRoute } from "next";
import { getStorefrontCatalog } from "@/features/storefront";
import { buildSitemapEntries, getSeoOrigin } from "@/features/storefront/seo";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const catalog = await getStorefrontCatalog();
  const ids = catalog.groupedCategories.flatMap((g) => g.products.map((p) => p.id));
  return buildSitemapEntries(getSeoOrigin(), ids);
}
