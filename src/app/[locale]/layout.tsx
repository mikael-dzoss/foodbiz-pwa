import type { Metadata } from "next";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { isBetaMode } from "@/config/beta";
import { isProductAnalyticsEnabled } from "@/config/analytics";
import { FeedbackLauncher } from "@/features/feedback";
import { ProductAnalyticsTracker } from "@/features/product-analytics";
import { getStorefrontBusinessId } from "@/lib/repositories/storefront";
import {
  isSupportedLocale,
  SUPPORTED_LOCALES,
  getDictionary,
  interpolate,
  type SupportedLocale,
} from "@/domain/i18n";
import { getStorefrontCatalog } from "@/features/storefront/catalog-data";
import { StorefrontShell } from "@/features/storefront/components/storefront-shell";
import {
  buildStorefrontRootMetadata,
  resolveStorefrontLocale,
  toMetaDescription,
} from "@/features/storefront/metadata";
import { RootDocument, rootMetadata, rootViewport } from "@/components/root-document";

export async function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }));
}

// The locale param must resolve before the shell (dictionary, catalog) can render, so this layout blocks.
export const instant = false;

export interface LocaleLayoutProps {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}

export const viewport = rootViewport;

export async function generateMetadata({ params }: LocaleLayoutProps): Promise<Metadata> {
  const locale = resolveStorefrontLocale((await params).locale);
  const { business } = await getStorefrontCatalog();
  const fallback = interpolate(getDictionary(locale).storefront.metaDescription, {
    business: business.name,
  });
  return {
    ...rootMetadata,
    ...buildStorefrontRootMetadata({
      businessName: business.name,
      description: toMetaDescription(business.description, fallback),
      locale,
    }),
  };
}

export default async function LocaleLayout({ children, params }: LocaleLayoutProps) {
  const resolvedParams = await params;
  // Unknown locales (/de, /xx/cart) are a real 404, not an English fallback.
  if (!isSupportedLocale(resolvedParams.locale)) notFound();
  const locale: SupportedLocale = resolvedParams.locale;

  const dict = getDictionary(locale);
  const { business, currentYear } = await getStorefrontCatalog();
  const betaMode = isBetaMode();
  const analyticsEnabled = isProductAnalyticsEnabled();
  const feedbackBusinessId = betaMode ? getStorefrontBusinessId() : null;

  return (
    // Root layout of the storefront: <html lang> is the requested locale in the server HTML.
    <RootDocument lang={locale}>
      <div className="flex min-h-full flex-1 flex-col">
        <StorefrontShell
          locale={locale}
          dict={dict.storefront}
          businessName={business.name}
          business={business}
          currentYear={currentYear}
          betaMode={betaMode}
        >
          {children}
        </StorefrontShell>
        {feedbackBusinessId ? (
          <FeedbackLauncher businessId={feedbackBusinessId} surface="storefront" locale={locale} />
        ) : null}
        {analyticsEnabled ? <ProductAnalyticsTracker surface="storefront" locale={locale} /> : null}
      </div>
    </RootDocument>
  );
}
