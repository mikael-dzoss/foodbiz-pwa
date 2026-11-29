import type { Metadata } from "next";
import { requireManagerSession } from "@/lib/auth";
import { getDictionary } from "@/domain/i18n";
import { CollectionPointsSettings } from "@/features/settings/components/collection-points-settings";
import { getCollectionPointsPageData } from "@/features/settings/settings-data";
import { getManagerLocale } from "@/lib/i18n/manager-locale";

export async function generateMetadata(): Promise<Metadata> {
  const dict = getDictionary(await getManagerLocale()).settings.collectionPoints;
  return { title: dict.title, description: dict.description };
}

export default async function CollectionPointsPage() {
  await requireManagerSession();
  const locale = await getManagerLocale();
  const data = await getCollectionPointsPageData();

  return (
    <CollectionPointsSettings
      collectionPointServiceEnabled={data.collectionPointServiceEnabled}
      initial={data.locations}
      locale={locale}
    />
  );
}
