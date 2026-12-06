import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_BUSINESS_ID, demoBusiness } from "@/lib/repositories/mock/fixtures";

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
  FeedbackLauncher: (props: { businessId: string; surface: string; locale: string }) => (
    <div
      data-testid="mock-feedback-launcher"
      data-business-id={props.businessId}
      data-surface={props.surface}
      data-locale={props.locale}
    />
  ),
}));

describe("Storefront LocaleLayout feedback mounting (#515, #516)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("mounts FeedbackLauncher only when BETA_MODE is enabled", async () => {
    const { default: LocaleLayout } = await import("../layout");

    vi.stubEnv("BETA_MODE", "false");
    const offJsx = await LocaleLayout({
      children: <span>child</span>,
      params: Promise.resolve({ locale: "en" }),
    });
    const { unmount } = render(offJsx);
    expect(screen.queryByTestId("mock-feedback-launcher")).toBeNull();
    unmount();

    vi.stubEnv("BETA_MODE", "true");
    const onJsx = await LocaleLayout({
      children: <span>child</span>,
      params: Promise.resolve({ locale: "fr" }),
    });
    render(onJsx);
    const mounted = screen.getByTestId("mock-feedback-launcher");
    expect(mounted.getAttribute("data-business-id")).toBe(DEMO_BUSINESS_ID);
    expect(mounted.getAttribute("data-surface")).toBe("storefront");
    expect(mounted.getAttribute("data-locale")).toBe("fr");
  });
});
