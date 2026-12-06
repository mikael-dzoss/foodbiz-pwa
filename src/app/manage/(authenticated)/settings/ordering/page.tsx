import type { Metadata } from "next";
import { requireManagerOrOwnerSession } from "@/lib/auth";
import { getDictionary } from "@/domain/i18n";
import { OrderingSettingsForm } from "@/features/settings";
import { getOrderingSettingsPageData } from "@/features/settings/settings-data";
import { getManagerLocale } from "@/lib/i18n/manager-locale";

export async function generateMetadata(): Promise<Metadata> {
  const dict = getDictionary(await getManagerLocale()).settings.ordering;
  return {
    title: dict.title,
    description: dict.description,
  };
}

export default async function OrderingSettingsPage() {
  await requireManagerOrOwnerSession();
  const locale = await getManagerLocale();
  const dict = getDictionary(locale);
  const data = await getOrderingSettingsPageData();

  return (
    <OrderingSettingsForm
      settings={data.settings}
      shopAddress={data.shopAddress}
      activeCollectionPointCount={data.activeCollectionPointCount}
      dict={dict.settings}
      locale={locale}
    />
  );
}
