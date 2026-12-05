import type { Metadata } from "next";
import { cookies } from "next/headers";
import { requireManagerSession } from "@/lib/auth";
import { ORDERS_DEFAULT_PERIOD_COOKIE, parseDefaultOrderPeriod } from "@/domain";
import { getDictionary } from "@/domain/i18n";
import { getManagerLocale } from "@/lib/i18n/manager-locale";
import { AppPreferencesForm } from "@/features/settings";

export async function generateMetadata(): Promise<Metadata> {
  const dict = getDictionary(await getManagerLocale()).settings.appPreferences;
  return {
    title: dict.title,
    description: dict.description,
  };
}

export default async function AppPreferencesPage() {
  await requireManagerSession();
  const currentLocale = await getManagerLocale();
  const dict = getDictionary(currentLocale);
  const currentDefaultOrderPeriod = parseDefaultOrderPeriod(
    (await cookies()).get(ORDERS_DEFAULT_PERIOD_COOKIE)?.value,
  );

  return (
    <AppPreferencesForm
      dict={dict.settings}
      currentLocale={currentLocale}
      currentDefaultOrderPeriod={currentDefaultOrderPeriod}
    />
  );
}
