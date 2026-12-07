import type { Metadata } from "next";
import { requireManagerOrOwnerSession } from "@/lib/auth";
import { getDictionary } from "@/domain/i18n";
import { TeamSettings } from "@/features/settings";
import { getTeamPageData } from "@/features/settings/team-data";
import { getManagerLocale } from "@/lib/i18n/manager-locale";
import { getRequestNow } from "@/lib/request-time";

// Request-time page: compares invitation expiry timestamps against the current instant.
export const instant = false;

export async function generateMetadata(): Promise<Metadata> {
  const dict = getDictionary(await getManagerLocale()).settings.team;
  return {
    title: dict.title,
    description: dict.description,
  };
}

export default async function TeamSettingsPage() {
  await requireManagerOrOwnerSession();
  const [data, locale, renderedAt] = await Promise.all([
    getTeamPageData(),
    getManagerLocale(),
    getRequestNow(),
  ]);
  const dict = getDictionary(locale);

  return <TeamSettings data={data} dict={dict.settings} renderedAt={renderedAt.toISOString()} />;
}
