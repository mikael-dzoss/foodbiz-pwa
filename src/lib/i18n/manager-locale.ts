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
 * The manager UI language. A signed-in manager's database preference wins over device state;
 * unauthenticated surfaces retain the cookie fallback. Deploy-skew DB failures fail to English.
 */
export const getManagerLocale = cache(async (): Promise<SupportedLocale> => {
  const cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value;
  const session = await getManagerSession();

  if (!session) {
    return cookieLocale && isSupportedLocale(cookieLocale) ? cookieLocale : DEFAULT_LOCALE;
  }

  try {
    const onboarding = await getRepositories().business.getManagerOnboarding(
      session.user.businessId,
      session.user.id,
    );
    return onboarding.preferredLocale ?? DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
});
