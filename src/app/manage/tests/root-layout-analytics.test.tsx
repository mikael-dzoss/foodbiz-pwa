import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as managerLocale from "@/lib/i18n/manager-locale";

vi.mock("@/components/root-document", () => ({
  RootDocument: ({ children }: { children: ReactNode }) => children,
  rootMetadata: {},
  rootViewport: {},
}));

vi.mock("@/components/i18n", () => ({
  ManagerLocaleProvider: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/lib/i18n/manager-locale", () => ({
  getManagerLocale: vi.fn(),
}));

vi.mock("@/features/product-analytics", () => ({
  ProductAnalyticsTracker: (props: { surface: string; locale: string }) => (
    <div
      data-testid="mock-product-analytics-tracker"
      data-surface={props.surface}
      data-locale={props.locale}
    />
  ),
}));

describe("ManageRootLayout product analytics mounting (#110)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("mounts ProductAnalyticsTracker only when product analytics is enabled", async () => {
    vi.mocked(managerLocale.getManagerLocale).mockResolvedValue("fr");
    const { default: ManageRootLayout } = await import("../layout");

    vi.stubEnv("ANALYTICS_ENABLED", "false");
    const offJsx = await ManageRootLayout({ children: <span>manage</span> });
    const { unmount } = render(offJsx);
    expect(screen.queryByTestId("mock-product-analytics-tracker")).toBeNull();
    unmount();

    vi.stubEnv("ANALYTICS_ENABLED", "true");
    const onJsx = await ManageRootLayout({ children: <span>manage</span> });
    render(onJsx);
    const mounted = screen.getByTestId("mock-product-analytics-tracker");
    expect(mounted.getAttribute("data-surface")).toBe("manager");
    expect(mounted.getAttribute("data-locale")).toBe("fr");
  });
});
