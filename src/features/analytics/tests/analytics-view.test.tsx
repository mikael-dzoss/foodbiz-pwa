import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { AnalyticsView } from "../components/analytics-view";
import { TrendChart } from "../components/trend-chart";
import type { AnalyticsData, TrendPoint } from "@/domain";

const trend: TrendPoint[] = [
  { start: "2026-11-09", end: "2026-11-09", revenue: 0, costs: 0, profit: 0 },
  { start: "2026-11-10", end: "2026-11-10", revenue: 3400, costs: 300, profit: 3100 },
  { start: "2026-11-11", end: "2026-11-11", revenue: 500, costs: 1200, profit: -700 },
];

const data: AnalyticsData = {
  preset: "last_7_days",
  period: { startDate: "2026-11-09", endDate: "2026-11-15" },
  bucket: "day",
  totals: { revenue: 3900, costs: 1500, profit: 2400, paidOrderCount: 3 },
  trend,
  topProducts: [
    { productId: "p1", name: "Salad", quantity: 3, revenue: 2400 },
    { productId: "p2", name: "Burger", quantity: 2, revenue: 1000 },
  ],
  byServiceType: [
    { key: "delivery", orders: 1, revenue: 2400 },
    { key: "pickup", orders: 2, revenue: 1500 },
  ],
  byChannel: [{ key: "phone", orders: 3, revenue: 3900 }],
  byPaymentMethod: [{ key: "unspecified", orders: 3, revenue: 3900 }],
};

describe("AnalyticsView", () => {
  it("shows totals, marks the active preset and offers a custom range", () => {
    render(<AnalyticsView data={data} />);
    expect(screen.getByTestId("analytics-revenue").textContent).toContain("€39.00");
    expect(screen.getByTestId("analytics-profit").textContent).toContain("€24.00");
    expect(screen.getByTestId("analytics-preset-last_7_days").getAttribute("aria-current")).toBe(
      "page",
    );
    expect(screen.getByTestId("analytics-preset-last_30_days").getAttribute("aria-current")).toBe(
      null,
    );
    expect(screen.getByTestId("analytics-preset-last_30_days").getAttribute("href")).toBe(
      "/manage/analytics?period=last_30_days",
    );
    expect(screen.getByTestId("analytics-from").getAttribute("value")).toBe("2026-11-09");
  });

  it("gives the chart a text alternative: label and a data table", () => {
    render(<AnalyticsView data={data} />);
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("by day");
    const table = screen.getByTestId("trend-table");
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    expect(table.textContent).toContain("-€7.00");
  });

  it("lists best sellers and breakdowns with readable labels", () => {
    render(<AnalyticsView data={data} />);
    expect(within(screen.getByTestId("top-products")).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByTestId("breakdown-service-type").textContent).toContain("Delivery");
    expect(screen.getByTestId("breakdown-payment-method").textContent).toContain("Not specified");
  });

  it("shows empty states", () => {
    render(
      <AnalyticsView
        data={{
          ...data,
          trend: [trend[0]],
          topProducts: [],
          byServiceType: [],
          byChannel: [],
          byPaymentMethod: [],
          bucket: "week",
        }}
      />,
    );
    expect(screen.getByTestId("trend-empty")).toBeDefined();
    expect(screen.queryByTestId("trend-chart")).toBeNull();
    expect(screen.getAllByText("No paid orders in this period.").length).toBeGreaterThan(1);
  });
});

describe("TrendChart", () => {
  const series = { revenue: "Revenue", costs: "Costs", profit: "Profit", legend: "Legend" };

  it("draws one polyline per series and a legend", () => {
    const { container } = render(
      <TrendChart points={trend} locale="en" ariaLabel="chart" series={series} />,
    );
    expect(container.querySelectorAll("polyline")).toHaveLength(3);
    expect(screen.getByTestId("legend-costs").textContent).toBe("Costs");
  });

  it("copes with a single point and many points", () => {
    const one = render(
      <TrendChart points={[trend[1]]} locale="fr" ariaLabel="chart" series={series} />,
    );
    expect(one.container.querySelectorAll("circle")).toHaveLength(3);
    one.unmount();
    const many = Array.from({ length: 20 }, (_, i) => ({
      ...trend[1],
      start: `2026-10-${String(i + 1).padStart(2, "0")}`,
    }));
    const { container } = render(
      <TrendChart points={many} locale="en" ariaLabel="chart" series={series} />,
    );
    expect(container.querySelectorAll("circle")).toHaveLength(0);
  });
});
