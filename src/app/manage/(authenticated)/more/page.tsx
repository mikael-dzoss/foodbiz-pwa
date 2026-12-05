import type { Metadata } from "next";
import { requireManagerSession } from "@/lib/auth";
import { getDictionary } from "@/domain/i18n";
import { MorePage } from "@/features/manager";
import { getBusinessProfile } from "@/features/settings/settings-data";
import { getManagerLocale } from "@/lib/i18n/manager-locale";

export async function generateMetadata(): Promise<Metadata> {
  const dict = getDictionary(await getManagerLocale());
  return {
    title: dict.nav.more,
    description: dict.manager.moreDescription,
  };
}

export default async function MoreMenuPage() {
  const session = await requireManagerSession();
  const business = await getBusinessProfile();

  return <MorePage business={business} manager={session.user} />;
}
