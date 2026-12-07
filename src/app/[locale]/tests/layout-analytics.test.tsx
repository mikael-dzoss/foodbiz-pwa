import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { demoBusiness } from "@/lib/repositories/mock/fixtures";

vi.mock("next/navigation", () => ({
  usePathname: () => "/en",
  notFound: () => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  },
}));

vi.mock("@/components/root-document", () => ({
  RootDocument: ({ children }: { children: ReactNode }) => children,
  rootMetadata: {},
  rootViewport: {},
}));

vi.mock("@/features/storefront/catalog-data", () => ({
  getStorefrontCatalog: vi.fn(async () => ({
    business: demoBusiness,
    currentYear: 2026,
  })),
}));

vi.mock("@/features/storefront/components/storefront-shell", () => ({
  StorefrontShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/features/feedback", () => ({
  FeedbackLauncher: () => null,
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

describe("Storefront LocaleLayout product analytics mounting (#110)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("mounts ProductAnalyticsTracker only when product analytics is enabled", async () => {
    const { default: LocaleLayout } = await import("../layout");

    vi.stubEnv("ANALYTICS_ENABLED", "false");
    const offJsx = await LocaleLayout({
      children: <span>child</span>,
      params: Promise.resolve({ locale: "en" }),
    });
    const { unmount } = render(offJsx);
    expect(screen.queryByTestId("mock-product-analytics-tracker")).toBeNull();
    unmount();

    vi.stubEnv("ANALYTICS_ENABLED", "true");
    const onJsx = await LocaleLayout({
      children: <span>child</span>,
      params: Promise.resolve({ locale: "fr" }),
    });
    render(onJsx);
    const mounted = screen.getByTestId("mock-product-analytics-tracker");
    expect(mounted.getAttribute("data-surface")).toBe("storefront");
    expect(mounted.getAttribute("data-locale")).toBe("fr");
  });
});
