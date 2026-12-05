import type { Metadata } from "next";
import { getDictionary, SUPPORTED_LOCALES } from "@/domain/i18n";
import { resolveStorefrontLocale, storefrontAlternates } from "@/features/storefront/metadata";
import { getStorefrontCatalog } from "@/features/storefront/catalog-data";
import { StorefrontCatalogView } from "@/features/storefront/components/storefront-catalog-view";
import { JsonLd } from "@/features/storefront/json-ld";
import { buildBusinessJsonLd, getSeoOrigin } from "@/features/storefront/seo";

export async function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }));
}

// No storefront loading boundary (the catalog is cached), so this navigation blocks on the page read.
export const instant = false;

export interface LocalePageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: LocalePageProps): Promise<Metadata> {
  const locale = resolveStorefrontLocale((await params).locale);
  return { alternates: storefrontAlternates(locale) };
}

export default async function LocaleHomePage({ params }: LocalePageProps) {
  const locale = resolveStorefrontLocale((await params).locale);
  const dict = getDictionary(locale);

  // Server-rendered, cached catalog query with 'use cache' (#80, #82)
  const catalog = await getStorefrontCatalog();

  return (
    <>
      <JsonLd
        data={buildBusinessJsonLd({
          origin: getSeoOrigin(),
          locale,
          business: catalog.business,
          weeklyHours: catalog.settings?.weeklyHours,
        })}
      />
      <StorefrontCatalogView catalog={catalog} locale={locale} dict={dict.storefront} />
    </>
  );
}
