import { Suspense } from "react";
import { getDictionary } from "@/domain/i18n";
import { resolveStorefrontLocale } from "@/features/storefront/metadata";
import { getStorefrontCatalog, StorefrontSheet } from "@/features/storefront";
import { CheckoutRouteContent } from "../../checkout/checkout-content";

export const instant = false;

export interface InterceptedCheckoutPageProps {
  params: Promise<{ locale: string }>;
}

export default async function InterceptedCheckoutPage({ params }: InterceptedCheckoutPageProps) {
  const locale = resolveStorefrontLocale((await params).locale);
  const dict = getDictionary(locale);
  const catalog = await getStorefrontCatalog();

  return (
    <StorefrontSheet
      title={dict.storefront.checkoutTitle}
      closeLabel={dict.common.close}
      testId="storefront-checkout-sheet"
    >
      <Suspense fallback={null}>
        <CheckoutRouteContent catalog={catalog} locale={locale} dict={dict.storefront} />
      </Suspense>
    </StorefrontSheet>
  );
}
