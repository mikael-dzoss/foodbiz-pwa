import type { ReactNode } from "react";
import { isBetaMode } from "@/config/beta";
import { getDictionary } from "@/domain/i18n";
import { DEFAULT_TIMEZONE } from "@/domain/timezone";
import { BusinessTimeZoneProvider } from "@/components/time/business-timezone";
import { FeedbackLauncher } from "@/features/feedback";
import { ManagerShell } from "@/features/manager";
import { requireManagerSession } from "@/lib/auth";
import { getManagerLocale } from "@/lib/i18n/manager-locale";
import { getRepositories } from "@/lib/repositories";

// The session check must resolve before the shell (and its business settings) can render.
export const instant = false;

export interface AuthenticatedManageLayoutProps {
  children: ReactNode;
}

export default async function AuthenticatedManageLayout({
  children,
}: AuthenticatedManageLayoutProps) {
  // Defense-in-depth: re-check session server-side
  const session = await requireManagerSession();
  const repos = getRepositories();
  const [settings, onboarding] = await Promise.all([
    repos.business.getSettings(session.user.businessId),
    repos.business.getManagerOnboarding(session.user.businessId, session.user.id),
  ]);
  const soundAlertsEnabled = settings?.soundAlerts ?? true;

  const locale = await getManagerLocale();
  const dict = getDictionary(locale);
  const betaMode = isBetaMode();

  return (
    <>
      <ManagerShell
        navDict={dict.nav}
        quickAddDict={dict.quickAdd}
        role={session.user.role}
        soundAlertsEnabled={soundAlertsEnabled}
        businessId={session.user.businessId}
        initialOnboarding={onboarding}
        loginSessionKey={session.loginSessionKey}
      >
        <BusinessTimeZoneProvider timeZone={settings?.timezone ?? DEFAULT_TIMEZONE}>
          {children}
        </BusinessTimeZoneProvider>
      </ManagerShell>
      {betaMode ? (
        <FeedbackLauncher businessId={session.user.businessId} surface="manager" locale={locale} />
      ) : null}
    </>
  );
}
