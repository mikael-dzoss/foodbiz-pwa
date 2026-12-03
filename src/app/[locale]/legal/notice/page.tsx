import type { Metadata } from "next";
import { getDictionary, SUPPORTED_LOCALES } from "@/domain/i18n";
import {
  buildStorefrontPageSocialMetadata,
  resolveStorefrontLocale,
  storefrontAlternates,
} from "@/features/storefront/metadata";
import { getStorefrontCatalog, LegalPageView } from "@/features/storefront";

export async function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }));
}

// No storefront loading boundary (the catalog is cached), so this navigation blocks on the page read.
export const instant = false;

export interface LegalNoticePageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: LegalNoticePageProps): Promise<Metadata> {
  const locale = resolveStorefrontLocale((await params).locale);
  const dict = getDictionary(locale).legal.notice;
  const { business } = await getStorefrontCatalog();

  return {
    title: dict.title,
    description: dict.description,
    alternates: storefrontAlternates(locale, "/legal/notice"),
    ...buildStorefrontPageSocialMetadata({
      title: dict.title,
      description: dict.description,
      businessName: business.name,
      locale,
    }),
  };
}

export default async function LegalNoticePage({ params }: LegalNoticePageProps) {
  const locale = resolveStorefrontLocale((await params).locale);
  const dict = getDictionary(locale);
  const { business } = await getStorefrontCatalog();

  return <LegalPageView kind="notice" business={business} locale={locale} dict={dict.legal} />;
}
