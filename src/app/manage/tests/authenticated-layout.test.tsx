import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MOCK_MANAGER_SESSION } from "@/domain";
import * as auth from "@/lib/auth";
import * as managerLocale from "@/lib/i18n/manager-locale";

vi.mock("@/lib/auth", () => ({
  requireManagerSession: vi.fn(),
}));

vi.mock("@/features/manager", () => ({
  ManagerShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/features/feedback", () => ({
  FeedbackLauncher: (props: { businessId: string; surface: string; locale: string }) => (
    <div
      data-testid="mock-feedback-launcher"
      data-business-id={props.businessId}
      data-surface={props.surface}
      data-locale={props.locale}
    />
  ),
}));

describe("AuthenticatedManageLayout feedback mounting (#515, #516)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("mounts FeedbackLauncher for signed-in manager only when BETA_MODE is enabled", async () => {
    vi.mocked(auth.requireManagerSession).mockResolvedValue({
      ...MOCK_MANAGER_SESSION,
      user: { ...MOCK_MANAGER_SESSION.user, role: "manager" },
    });
    vi.mocked(managerLocale.getManagerLocale).mockResolvedValue("fr");

    const { default: AuthenticatedManageLayout } = await import("../(authenticated)/layout");

    vi.stubEnv("BETA_MODE", "false");
    const offJsx = await AuthenticatedManageLayout({ children: <span>manage</span> });
    const { unmount } = render(offJsx);
    expect(screen.queryByTestId("mock-feedback-launcher")).toBeNull();
    unmount();

    vi.stubEnv("BETA_MODE", "true");
    const onJsx = await AuthenticatedManageLayout({ children: <span>manage</span> });
    render(onJsx);
    const mounted = screen.getByTestId("mock-feedback-launcher");
    expect(mounted.getAttribute("data-business-id")).toBe(MOCK_MANAGER_SESSION.user.businessId);
    expect(mounted.getAttribute("data-surface")).toBe("manager");
    expect(mounted.getAttribute("data-locale")).toBe("fr");
  });
});
