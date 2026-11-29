import { describe, expect, it } from "vitest";
import {
  analyticsQuerySchema,
  buildAnalytics,
  calculateKpiMetrics,
  resolveAnalyticsRange,
  type Expense,
  type Order,
} from "../index";

const TZ = "Europe/Paris";
const NOW = new Date("2026-11-15T10:00:00.000Z");
const biz = "11111111-1111-4111-8111-111111111111";
const P1 = "33333333-3333-4111-8111-333333333333";
const P2 = "55555555-5555-4111-8111-555555555555";

function order(o: Partial<Order>): Order {
  return {
    id: "22222222-2222-4111-8111-222222222222",
    businessId: biz,
    guestId: "77777777-7777-4111-8111-777777777777",
    serviceType: "pickup",
    channel: "storefront",
    status: "COMPLETED",
    paid: "paid",
    paymentPreference: "on_handover",
    paymentMethod: "cash",
    paidAt: "2026-11-10T12:00:00.000Z",
    requestedDate: "2026-11-10",
    items: [
      { productId: P1, productName: "Burger", quantity: 2, unitPrice: 500, totalPrice: 1000 },
    ],
    totalAmount: 1000,
    createdAt: "2026-11-10T10:00:00.000Z",
    updatedAt: "2026-11-10T12:30:00.000Z",
    ...o,
  };
}

function expense(e: Partial<Expense>): Expense {
  return {
    id: "44444444-4444-4111-8111-444444444444",
    businessId: biz,
    amount: 300,
    date: "2026-11-10",
    description: "Ingredients",
    tags: ["supplies"],
    createdAt: "2026-11-10T09:00:00.000Z",
    ...e,
  };
}

const q = (p: Record<string, string>) => analyticsQuerySchema.parse(p);

describe("resolveAnalyticsRange", () => {
  it("resolves presets in the business zone", () => {
    expect(resolveAnalyticsRange(q({ preset: "last_7_days" }), NOW, TZ).range).toEqual({
      startDate: "2026-11-09",
      endDate: "2026-11-15",
    });
    expect(resolveAnalyticsRange(q({ preset: "last_month" }), NOW, TZ).range).toEqual({
      startDate: "2026-10-01",
      endDate: "2026-10-31",
    });
  });

  it("falls back to 30 days on junk or an incomplete custom range", () => {
    expect(q({ preset: "nope" }).preset).toBe("last_30_days");
    const r = resolveAnalyticsRange(q({ preset: "custom", from: "2026-11-01" }), NOW, TZ);
    expect(r.preset).toBe("last_30_days");
    expect(r.range.endDate).toBe("2026-11-15");
  });

  it("swaps reversed bounds and clips overlong ranges", () => {
    expect(
      resolveAnalyticsRange(q({ preset: "custom", from: "2026-11-10", to: "2026-11-01" }), NOW, TZ)
        .range,
    ).toEqual({ startDate: "2026-11-01", endDate: "2026-11-10" });
    const clipped = resolveAnalyticsRange(
      q({ preset: "custom", from: "2020-01-01", to: "2026-11-01" }),
      NOW,
      TZ,
    ).range;
    expect(clipped.endDate).toBe("2026-11-01");
    expect(clipped.startDate).toBe("2025-11-01");
  });
});

describe("buildAnalytics", () => {
  const orders = [
    order({ id: "a1", totalAmount: 1000 }),
    order({
      id: "a2",
      totalAmount: 2400,
      serviceType: "delivery",
      channel: "phone",
      paymentMethod: "card",
      items: [
        { productId: P2, productName: "Salad", quantity: 3, unitPrice: 800, totalPrice: 2400 },
      ],
    }),
    order({ id: "a3", status: "CANCELLED", totalAmount: 9999 }),
    order({ id: "a4", paid: "unpaid", paidAt: null, totalAmount: 7777 }),
    order({ id: "a5", paidAt: "2026-09-01T12:00:00.000Z", totalAmount: 5555 }),
  ];
  const expenses = [expense({ amount: 300 }), expense({ id: "e2", date: "2026-08-01" })];
  const data = buildAnalytics({
    orders,
    expenses,
    query: q({ preset: "last_7_days" }),
    now: NOW,
    timeZone: TZ,
  });

  it("matches the KPI totals for the same range", () => {
    const kpi = calculateKpiMetrics({ orders, expenses, period: data.period, timeZone: TZ });
    expect(data.totals).toMatchObject({
      revenue: 3400,
      costs: 300,
      profit: 3100,
      paidOrderCount: 2,
    });
    expect(data.totals.revenue).toBe(kpi.revenue);
    expect(data.trend.reduce((s, p) => s + p.revenue, 0)).toBe(3400);
    expect(data.trend.reduce((s, p) => s + p.profit, 0)).toBe(3100);
  });

  it("buckets by day with zero-filled gaps", () => {
    expect(data.bucket).toBe("day");
    expect(data.trend).toHaveLength(7);
    expect(data.trend.find((p) => p.start === "2026-11-10")).toMatchObject({
      revenue: 3400,
      costs: 300,
      profit: 3100,
    });
    expect(data.trend[0]).toMatchObject({ revenue: 0, costs: 0, profit: 0 });
  });

  it("buckets by Monday-based week beyond 31 days", () => {
    const w = buildAnalytics({
      orders,
      expenses,
      query: q({ preset: "custom", from: "2026-10-01", to: "2026-11-15" }),
      now: NOW,
      timeZone: TZ,
    });
    expect(w.bucket).toBe("week");
    expect(w.trend[0]).toMatchObject({ start: "2026-10-01", end: "2026-10-04" });
    expect(w.trend.find((p) => p.start <= "2026-11-10" && p.end >= "2026-11-10")?.revenue).toBe(
      3400,
    );
    expect(w.trend.reduce((s, p) => s + p.revenue, 0)).toBe(w.totals.revenue);
  });

  it("ranks products by units and breaks sales down", () => {
    expect(data.topProducts.map((p) => [p.name, p.quantity, p.revenue])).toEqual([
      ["Salad", 3, 2400],
      ["Burger", 2, 1000],
    ]);
    expect(data.byServiceType).toEqual([
      { key: "delivery", orders: 1, revenue: 2400 },
      { key: "pickup", orders: 1, revenue: 1000 },
    ]);
    expect(data.byChannel.map((r) => r.key)).toEqual(["phone", "storefront"]);
    expect(data.byPaymentMethod.map((r) => r.key)).toEqual(["card", "cash"]);
  });

  it("uses the business day, not UTC, for late-evening payments", () => {
    const late = buildAnalytics({
      orders: [order({ paidAt: "2026-11-10T23:30:00.000Z" })],
      expenses: [],
      query: q({ preset: "last_7_days" }),
      now: NOW,
      timeZone: TZ,
    });
    expect(late.trend.find((p) => p.revenue > 0)?.start).toBe("2026-11-11");
  });

  it("handles empty data and unspecified payment methods", () => {
    const e = buildAnalytics({ orders: [], expenses: [], query: q({}), now: NOW, timeZone: TZ });
    expect(e.totals.revenue).toBe(0);
    expect(e.topProducts).toEqual([]);
    const u = buildAnalytics({
      orders: [order({ paymentMethod: null })],
      expenses: [],
      query: q({ preset: "last_7_days" }),
      now: NOW,
      timeZone: TZ,
    });
    expect(u.byPaymentMethod[0].key).toBe("unspecified");
  });
});
