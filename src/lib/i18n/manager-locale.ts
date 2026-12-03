import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { getManagerSession } from "@/lib/auth";
import { getRepositories } from "@/lib/repositories";
import {
  DEFAULT_LOCALE,
  isSupportedLocale,
  LOCALE_COOKIE,
  type SupportedLocale,
} from "@/domain/i18n";

/**
 * The manager UI language. A current-device cookie wins; after a reinstall, the signed-in
 * manager's database preference supplies the fallback before English is used.
 */
export const getManagerLocale = cache(async (): Promise<SupportedLocale> => {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (value && isSupportedLocale(value)) return value;

  const session = await getManagerSession();
  if (!session) return DEFAULT_LOCALE;

  const onboarding = await getRepositories().business.getManagerOnboarding(
    session.user.businessId,
    session.user.id,
  );
  return onboarding.preferredLocale ?? DEFAULT_LOCALE;
});
