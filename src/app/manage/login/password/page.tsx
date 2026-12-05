import type { Metadata } from "next";
import { sanitizeManagerRedirectPath } from "@/domain/auth";
import { getDictionary, isSupportedLocale, type SupportedLocale } from "@/domain/i18n";
import { PasswordResetFlow } from "@/features/auth/components/password-reset-flow";
import { getManagerLocale } from "@/lib/i18n/manager-locale";

export interface ManagerPasswordPageProps {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
  locale?: SupportedLocale;
  next?: string;
}

export async function generateMetadata(props: ManagerPasswordPageProps = {}): Promise<Metadata> {
  const resolvedParams = props.searchParams ? await props.searchParams : {};
  const rawLocale =
    typeof resolvedParams.locale === "string" ? resolvedParams.locale : props.locale;
  const locale: SupportedLocale =
    rawLocale && isSupportedLocale(rawLocale) ? rawLocale : await getManagerLocale();
  const dict = getDictionary(locale).auth.passwordReset;
  return {
    title: dict.pageHeading,
    description: dict.step1Intro,
    robots: { index: false, follow: false },
  };
}

// Reads locale/searchParams per request and renders the public password set/reset flow.
export const instant = false;

export default async function ManagerPasswordPage(props: ManagerPasswordPageProps = {}) {
  const resolvedParams = props.searchParams ? await props.searchParams : {};
  const rawLocale =
    typeof resolvedParams.locale === "string" ? resolvedParams.locale : props.locale;
  const rawNext = typeof resolvedParams.next === "string" ? resolvedParams.next : props.next;

  const locale: SupportedLocale =
    rawLocale && isSupportedLocale(rawLocale) ? rawLocale : await getManagerLocale();
  const next = rawNext ? sanitizeManagerRedirectPath(rawNext) : undefined;

  return <PasswordResetFlow locale={locale} next={next} />;
}
