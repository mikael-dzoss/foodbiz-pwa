import type { Metadata } from "next";
import type { ReactNode } from "react";
import { APP_METADATA } from "@/config/app";
import { isProductAnalyticsEnabled } from "@/config/analytics";
import { getDictionary } from "@/domain/i18n";
import { ManagerLocaleProvider } from "@/components/i18n";
import { RootDocument, rootMetadata, rootViewport } from "@/components/root-document";
import { ProductAnalyticsTracker } from "@/features/product-analytics";
import { getManagerLocale } from "@/lib/i18n/manager-locale";

// The manager language comes from a cookie, so the area renders per request (it is auth-gated anyway).
export const instant = false;

export interface ManageRootLayoutProps {
  children: ReactNode;
}

// Pages set a bare title ("Orders"); the template appends the app name exactly once.
export const viewport = rootViewport;

export async function generateMetadata(): Promise<Metadata> {
  const dict = getDictionary(await getManagerLocale());
  return {
    ...rootMetadata,
    title: { default: APP_METADATA.manager.name, template: `%s · ${APP_METADATA.manager.name}` },
    description: dict.manager.meta.appDescription,
    applicationName: APP_METADATA.manager.name,
    appleWebApp: {
      capable: true,
      title: APP_METADATA.manager.shortName,
      statusBarStyle: "default",
    },
    manifest: APP_METADATA.manager.manifestPath,
    robots: { index: false, follow: false },
  };
}

export default async function ManageRootLayout({ children }: ManageRootLayoutProps) {
  const locale = await getManagerLocale();
  const analyticsEnabled = isProductAnalyticsEnabled();
  return (
    // Root layout of the manager: <html lang> follows the locale cookie, server-side.
    <RootDocument lang={locale}>
      {/* key: the provider's value never changes after first render; a language switch remounts. */}
      <ManagerLocaleProvider key={locale} locale={locale}>
        {children}
        {analyticsEnabled ? <ProductAnalyticsTracker surface="manager" locale={locale} /> : null}
      </ManagerLocaleProvider>
    </RootDocument>
  );
}
