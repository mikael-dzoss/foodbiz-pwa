import { Suspense, type ReactNode } from "react";
import type { StorefrontBusiness } from "@/domain/storefront-business";
import type { StorefrontDictionary, SupportedLocale } from "@/domain/i18n";
import { SkipLink } from "@/components/ui/skip-link";
import { StorefrontBetaBanner } from "./storefront-beta-banner";
import { StorefrontHeader } from "./storefront-header";
import { StorefrontFooter } from "./storefront-footer";
import { BackToManagerButton } from "./back-to-manager-button";
import { CartProvider } from "../context/cart-context";
import { MenuSearchProvider } from "../context/menu-search-context";

export interface StorefrontShellProps {
  children: ReactNode;
  locale: SupportedLocale;
  dict: StorefrontDictionary;
  businessName?: string;
  business?: StorefrontBusiness;
  currentYear?: number;
  cartCount?: number;
  betaMode?: boolean;
}

export function StorefrontShell({
  children,
  locale,
  dict,
  businessName,
  business,
  currentYear,
  cartCount,
  betaMode = false,
}: StorefrontShellProps) {
  const resolvedName = business?.name?.trim() || businessName;

  return (
    <CartProvider>
      <MenuSearchProvider>
        <div className="bg-background text-foreground relative flex min-h-screen flex-col">
          <SkipLink label={dict.skipToContent} />
          {betaMode && <StorefrontBetaBanner dict={dict} />}
          <Suspense fallback={null}>
            <StorefrontHeader
              locale={locale}
              dict={dict}
              businessName={resolvedName}
              logoUrl={business?.logoUrl?.trim() || null}
              bannerUrl={business?.bannerUrl?.trim() || null}
              cartCount={cartCount}
            />
          </Suspense>
          <BackToManagerButton label={dict.backToManager} />
          <main
            id="main-content"
            tabIndex={-1}
            className="mx-auto w-full max-w-4xl flex-1 px-4 py-6 focus:outline-none sm:px-6"
          >
            {children}
          </main>
          <Suspense fallback={null}>
            <StorefrontFooter
              locale={locale}
              dict={dict}
              business={business}
              businessName={resolvedName}
              currentYear={currentYear}
            />
          </Suspense>
        </div>
      </MenuSearchProvider>
    </CartProvider>
  );
}
