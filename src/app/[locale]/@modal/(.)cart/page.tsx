import { Suspense } from "react";
import { getDictionary } from "@/domain/i18n";
import { resolveStorefrontLocale } from "@/features/storefront/metadata";
import { getStorefrontCatalog, CartView, StorefrontSheet } from "@/features/storefront";

export const instant = false;

export interface InterceptedCartPageProps {
  params: Promise<{ locale: string }>;
}

export default async function InterceptedCartPage({ params }: InterceptedCartPageProps) {
  const locale = resolveStorefrontLocale((await params).locale);
  const dict = getDictionary(locale);
  const catalog = await getStorefrontCatalog();

  return (
    <StorefrontSheet
      title={dict.storefront.yourCart}
      closeLabel={dict.common.close}
      testId="storefront-cart-sheet"
    >
      <Suspense fallback={null}>
        <CartView
          locale={locale}
          dict={dict.storefront}
          inSheet
          minOrderAmount={catalog.settings?.minOrderAmount ?? 0}
          isAcceptingOrders={catalog.isAcceptingOrders}
          settings={catalog.settings}
          standardDeliveryEnabled={catalog.standardDeliveryEnabled}
          collectionPoints={catalog.collectionPoints}
        />
      </Suspense>
    </StorefrontSheet>
  );
}
