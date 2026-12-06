import { connection } from "next/server";
import type { StorefrontDictionary, SupportedLocale } from "@/domain/i18n";
import { isOpenAt } from "@/domain/opening-hours";
import {
  evaluateStoreOperatingStatus,
  hasStructuredHours,
  CheckoutView,
  type StorefrontCatalogData,
} from "@/features/storefront";

export async function CheckoutRouteContent({
  catalog,
  locale,
  dict,
  betaMode = false,
}: {
  catalog: StorefrontCatalogData;
  locale: SupportedLocale;
  dict: StorefrontDictionary;
  betaMode?: boolean;
}) {
  await connection();
  const now = new Date();
  const status = evaluateStoreOperatingStatus(catalog.settings, now);
  const { isAcceptingOrders } = status;
  const isOpen =
    catalog.settings && hasStructuredHours(catalog.settings)
      ? isAcceptingOrders &&
        isOpenAt(
          {
            weekly: catalog.settings.weeklyHours ?? null,
            exceptions: catalog.settings.hoursExceptions ?? [],
          },
          catalog.settings.timezone,
          now,
        )
      : status.isOpen;

  return (
    <CheckoutView
      business={catalog.business}
      settings={catalog.settings}
      standardDeliveryEnabled={catalog.standardDeliveryEnabled}
      collectionPoints={catalog.collectionPoints}
      locale={locale}
      dict={dict}
      isOpen={isOpen}
      isAcceptingOrders={isAcceptingOrders}
      nowIso={now.toISOString()}
      betaMode={betaMode}
    />
  );
}
