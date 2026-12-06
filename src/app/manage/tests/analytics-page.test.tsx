import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import AnalyticsPage, { generateMetadata } from "../(authenticated)/analytics/page";
import * as auth from "@/lib/auth";
import * as analyticsData from "@/features/analytics/analytics-data";
import { buildAnalytics, analyticsQuerySchema } from "@/domain";

afterEach(() => {
  vi.clearAllMocks();
});

vi.mock("@/lib/auth", () => ({
  requireManagerSession: vi.fn(async () => ({ user: { role: "manager" } })),
  requireManagerOrOwnerSession: vi.fn(async () => ({ user: { role: "manager" } })),
}));

vi.mock("@/lib/i18n/manager-locale", () => ({ getManagerLocale: async () => "en" }));

vi.mock("@/features/analytics/components/analytics-view", () => ({
  AnalyticsView: ({ data }: { data: { preset: string } }) => (
    <div data-testid="analytics-view">Analytics - {data.preset}</div>
  ),
}));

function dataFor(params: Record<string, string>) {
  return buildAnalytics({
    orders: [],
    expenses: [],
    query: analyticsQuerySchema.parse(params),
    now: new Date("2026-10-15T12:00:00Z"),
    timeZone: "UTC",
  });
}

describe("AnalyticsPage", () => {
  it("parses the period and custom bounds from the URL", async () => {
    const spy = vi
      .spyOn(analyticsData, "getAnalyticsData")
      .mockResolvedValue(dataFor({ preset: "custom", from: "2026-10-01", to: "2026-10-10" }));
    render(
      await AnalyticsPage({
        searchParams: Promise.resolve({ period: "custom", from: "2026-10-01", to: "2026-10-10" }),
      }),
    );
    expect(auth.requireManagerOrOwnerSession).toHaveBeenCalled();
    expect(spy).toHaveBeenCalledWith({ preset: "custom", from: "2026-10-01", to: "2026-10-10" });
    expect(screen.getByTestId("analytics-view").textContent).toContain("custom");
  });

  it("defaults to the last 30 days for a missing or invalid period", async () => {
    const spy = vi.spyOn(analyticsData, "getAnalyticsData").mockResolvedValue(dataFor({}));
    await AnalyticsPage();
    await AnalyticsPage({ searchParams: Promise.resolve({ period: "bogus", from: "x" }) });
    expect(spy).toHaveBeenNthCalledWith(1, expect.objectContaining({ preset: "last_30_days" }));
    expect(spy).toHaveBeenNthCalledWith(2, expect.objectContaining({ preset: "last_30_days" }));
  });

  it("sets the page metadata", async () => {
    expect((await generateMetadata()).title).toBe("Analytics");
  });
});
