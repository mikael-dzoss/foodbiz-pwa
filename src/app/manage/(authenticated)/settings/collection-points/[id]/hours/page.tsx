import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireManagerOrOwnerSession } from "@/lib/auth";
import { getDictionary } from "@/domain/i18n";
import { CollectionPointHoursSettings } from "@/features/settings/components/collection-point-hours-settings";
import { getCollectionPoint } from "@/features/settings/settings-data";
import { getManagerLocale } from "@/lib/i18n/manager-locale";

export async function generateMetadata(): Promise<Metadata> {
  const dict = getDictionary(await getManagerLocale()).settings.collectionPoints;
  return { title: dict.hoursTitle, description: dict.hoursDescription };
}

export default async function CollectionPointHoursPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireManagerOrOwnerSession();
  const { id } = await params;
  const location = await getCollectionPoint(id);
  if (!location) notFound();
  const locale = await getManagerLocale();

  return (
    <CollectionPointHoursSettings
      locationId={location.id}
      locationName={location.name}
      initial={location.weeklyHours}
      locale={locale}
    />
  );
}
