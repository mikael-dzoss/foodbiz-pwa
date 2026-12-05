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
 * The manager UI language: honors the `foodbiz_locale` cookie (set by language selection and
 * cleared on sign-out), falling back to the signed-in manager's saved database preference across
 * reinstalls/devices. Deploy-skew DB failures fall back to English.
 */
export const getManagerLocale = cache(async (): Promise<SupportedLocale> => {
  const cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (cookieLocale && isSupportedLocale(cookieLocale)) return cookieLocale;

  const session = await getManagerSession();
  if (!session) return DEFAULT_LOCALE;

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
