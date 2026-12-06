import { Suspense } from "react";
import type { Metadata } from "next";
import { requireManagerOrOwnerSession } from "@/lib/auth";
import { getDictionary } from "@/domain/i18n";
import { CollectionPointsSettings } from "@/features/settings/components/collection-points-settings";
import { getCollectionPointsPageData } from "@/features/settings/settings-data";
import { getManagerLocale } from "@/lib/i18n/manager-locale";
import SettingsLoading from "../loading";

export async function generateMetadata(): Promise<Metadata> {
  const dict = getDictionary(await getManagerLocale()).settings.collectionPoints;
  return { title: dict.title, description: dict.description };
}

export interface CollectionPointsPageProps {
  searchParams?: Promise<{ action?: string }>;
}

export default function CollectionPointsPage({ searchParams }: CollectionPointsPageProps = {}) {
  return (
    <Suspense fallback={<SettingsLoading />}>
      <CollectionPointsPageContent searchParams={searchParams} />
    </Suspense>
  );
}

async function CollectionPointsPageContent({ searchParams }: CollectionPointsPageProps) {
  await requireManagerOrOwnerSession();
  const locale = await getManagerLocale();
  const [data, params] = await Promise.all([
    getCollectionPointsPageData(),
    searchParams ? searchParams : Promise.resolve(undefined),
  ]);

  return (
    <CollectionPointsSettings
      collectionPointServiceEnabled={data.collectionPointServiceEnabled}
      collectionPointFeeOverrideEnabled={data.collectionPointFeeOverrideEnabled}
      collectionPointFeeOverrideCents={data.collectionPointFeeOverrideCents}
      initial={data.locations}
      initialAction={params?.action}
      locale={locale}
    />
  );
}
