import type { ReactNode } from "react";
import type { BusinessMemberRole } from "@/domain/business";
import type { NavigationDictionary, QuickAddDictionary } from "@/domain/i18n";
import type { ManagerOnboarding } from "@/domain/onboarding";
import { SkipLink } from "@/components/ui/skip-link";
import { OrderAlertsProvider } from "@/features/orders";
import { ManagerBottomNav } from "./manager-bottom-nav";
import { ManagerOnboardingDialog } from "./manager-onboarding";
import { ManagerSidebar } from "./manager-sidebar";
import { ManagerTip } from "./manager-tip";

export interface ManagerShellProps {
  children: ReactNode;
  navDict: NavigationDictionary;
  quickAddDict: QuickAddDictionary;
  role?: BusinessMemberRole;
  soundAlertsEnabled?: boolean;
  businessId?: string;
  initialOnboarding?: ManagerOnboarding;
  loginSessionKey?: string;
}

const DEFAULT_ONBOARDING: ManagerOnboarding = {
  preferredLocale: "en",
  tourStatus: "completed",
};

export function ManagerShell({
  children,
  navDict,
  quickAddDict,
  role = "owner",
  soundAlertsEnabled = true,
  businessId,
  initialOnboarding = DEFAULT_ONBOARDING,
  loginSessionKey = "manager-default-login",
}: ManagerShellProps) {
  return (
    <OrderAlertsProvider initialSoundAlerts={soundAlertsEnabled} businessId={businessId}>
      <div className="bg-background text-foreground flex min-h-full flex-col">
        <SkipLink label={navDict.skipToContent} />
        {/* Desktop Sidebar */}
        <ManagerSidebar navDict={navDict} quickAddDict={quickAddDict} role={role} />

        {/* Main Content Area */}
        <div className="flex flex-1 flex-col md:pl-64">
          <main
            id="main-content"
            tabIndex={-1}
            className="flex-1 p-4 pb-24 focus:outline-none md:p-8 md:pb-8"
          >
            <ManagerTip initialOnboarding={initialOnboarding} />
            {children}
          </main>
        </div>

        {/* Mobile Bottom Navigation */}
        <ManagerBottomNav navDict={navDict} quickAddDict={quickAddDict} role={role} />

        {/* First-login language picker & guided tour */}
        <ManagerOnboardingDialog
          initialOnboarding={initialOnboarding}
          loginSessionKey={loginSessionKey}
        />
      </div>
    </OrderAlertsProvider>
  );
}
