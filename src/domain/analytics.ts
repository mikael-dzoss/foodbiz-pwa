import { z } from "zod";
import { isoDateSchema } from "./common";
import type { Expense } from "./expense";
import {
  type DateRange,
  calculateKpiMetrics,
  getExpenseDate,
  getOrderPaidDate,
  resolveDateRange,
} from "./kpis";
import type { Order } from "./order";

export const analyticsPresetSchema = z.enum([
  "last_7_days",
  "last_30_days",
  "this_month",
  "last_month",
  "custom",
]);
export type AnalyticsPreset = z.infer<typeof analyticsPresetSchema>;

/** A custom range longer than this is clipped, so a typo cannot ask for decades of buckets. */
export const MAX_ANALYTICS_DAYS = 366;
/** Up to this many days the trend is bucketed by day, beyond it by week. */
export const DAILY_BUCKET_MAX_DAYS = 31;
export const TOP_PRODUCTS_LIMIT = 5;

export const analyticsQuerySchema = z.object({
  preset: analyticsPresetSchema.catch("last_30_days"),
  from: isoDateSchema.optional().catch(undefined),
  to: isoDateSchema.optional().catch(undefined),
});
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

const DAY = 24 * 60 * 60 * 1000;

function dayMs(day: string): number {
  const [y, m, d] = day.split("-").map((n) => parseInt(n, 10));
  return Date.UTC(y, m - 1, d);
}

function toDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function countDays(range: DateRange): number {
  return Math.round((dayMs(range.endDate) - dayMs(range.startDate)) / DAY) + 1;
}

/**
 * Resolves the analytics query into calendar days of the business zone. A custom range with a
 * missing bound falls back to the last 30 days; reversed bounds are swapped; a range above
 * {@link MAX_ANALYTICS_DAYS} is clipped to its most recent days.
 */
export function resolveAnalyticsRange(
  query: AnalyticsQuery,
  now: Date,
  timeZone: string,
): { preset: AnalyticsPreset; range: DateRange } {
  if (query.preset !== "custom" || !query.from || !query.to) {
    const preset = query.preset === "custom" ? "last_30_days" : query.preset;
    return { preset, range: resolveDateRange(preset, now, timeZone) };
  }
  const [startDate, endDate] =
    query.from <= query.to ? [query.from, query.to] : [query.to, query.from];
  const range =
    countDays({ startDate, endDate }) > MAX_ANALYTICS_DAYS
      ? { startDate: toDay(dayMs(endDate) - (MAX_ANALYTICS_DAYS - 1) * DAY), endDate }
      : { startDate, endDate };
  return { preset: "custom", range };
}

export type AnalyticsBucketSize = "day" | "week";

export interface TrendPoint {
  /** First calendar day of the bucket inside the range (YYYY-MM-DD). */
  readonly start: string;
  /** Last calendar day of the bucket inside the range. */
  readonly end: string;
  readonly revenue: number;
  readonly costs: number;
  readonly profit: number;
}

export function bucketSizeFor(range: DateRange): AnalyticsBucketSize {
  return countDays(range) <= DAILY_BUCKET_MAX_DAYS ? "day" : "week";
}

/** Monday of the week containing `day`. */
function weekStart(day: string): string {
  const ms = dayMs(day);
  const weekday = (new Date(ms).getUTCDay() + 6) % 7;
  return toDay(ms - weekday * DAY);
}

export interface BreakdownRow {
  readonly key: string;
  readonly orders: number;
  readonly revenue: number;
}

export interface TopProductRow {
  readonly productId: string;
  readonly name: string;
  readonly quantity: number;
  readonly revenue: number;
}

export interface AnalyticsData {
  readonly preset: AnalyticsPreset;
  readonly period: DateRange;
  readonly bucket: AnalyticsBucketSize;
  readonly totals: { revenue: number; costs: number; profit: number; paidOrderCount: number };
  readonly trend: readonly TrendPoint[];
  readonly topProducts: readonly TopProductRow[];
  readonly byServiceType: readonly BreakdownRow[];
  readonly byChannel: readonly BreakdownRow[];
  readonly byPaymentMethod: readonly BreakdownRow[];
}

export interface BuildAnalyticsInput {
  orders: readonly Order[];
  expenses: readonly Expense[];
  query: AnalyticsQuery;
  now: Date;
  timeZone: string;
}

function tally(rows: readonly { key: string; revenue: number }[]): readonly BreakdownRow[] {
  const map = new Map<string, BreakdownRow>();
  for (const { key, revenue } of rows) {
    const prev = map.get(key) ?? { key, orders: 0, revenue: 0 };
    map.set(key, { key, orders: prev.orders + 1, revenue: prev.revenue + revenue });
  }
  return [...map.values()].toSorted((a, b) => b.revenue - a.revenue || a.key.localeCompare(b.key));
}

/**
 * Revenue, costs and profit over time plus best sellers and breakdowns. Revenue and costs follow
 * the dashboard KPI rules (paid and not cancelled, counted on the paid day; expenses on their
 * date), so the totals match `calculateKpiMetrics` for the same range.
 */
export function buildAnalytics(input: BuildAnalyticsInput): AnalyticsData {
  const { orders, expenses, timeZone } = input;
  const { preset, range } = resolveAnalyticsRange(input.query, input.now, timeZone);
  const bucket = bucketSizeFor(range);
  const keyOf = (day: string) => (bucket === "day" ? day : weekStart(day));
  const inRange = (day: string) => day >= range.startDate && day <= range.endDate;

  // Empty buckets stay in the series so a quiet day reads as zero, not as missing data.
  const points = new Map<string, { start: string; end: string; revenue: number; costs: number }>();
  for (let ms = dayMs(range.startDate); ms <= dayMs(range.endDate); ms += DAY) {
    const day = toDay(ms);
    const key = keyOf(day);
    points.set(key, { start: points.get(key)?.start ?? day, end: day, revenue: 0, costs: 0 });
  }

  const paid: Order[] = [];
  for (const order of orders) {
    if (order.status === "CANCELLED") continue;
    const day = getOrderPaidDate(order, timeZone);
    if (!day || !inRange(day)) continue;
    paid.push(order);
    const point = points.get(keyOf(day));
    if (point) point.revenue += order.totalAmount;
  }
  for (const expense of expenses) {
    const day = getExpenseDate(expense, timeZone);
    if (!inRange(day)) continue;
    const point = points.get(keyOf(day));
    if (point) point.costs += expense.amount;
  }

  const products = new Map<string, TopProductRow>();
  for (const order of paid) {
    for (const item of order.items) {
      const prev = products.get(item.productId) ?? {
        productId: item.productId,
        name: item.productName,
        quantity: 0,
        revenue: 0,
      };
      products.set(item.productId, {
        ...prev,
        quantity: prev.quantity + item.quantity,
        revenue: prev.revenue + item.totalPrice,
      });
    }
  }

  const kpis = calculateKpiMetrics({ orders, expenses, period: range, timeZone });

  return {
    preset,
    period: range,
    bucket,
    totals: {
      revenue: kpis.revenue,
      costs: kpis.costs,
      profit: kpis.profit,
      paidOrderCount: kpis.paidOrderCount,
    },
    trend: [...points.values()].map((p) => ({ ...p, profit: p.revenue - p.costs })),
    topProducts: [...products.values()]
      .toSorted(
        (a, b) => b.quantity - a.quantity || b.revenue - a.revenue || a.name.localeCompare(b.name),
      )
      .slice(0, TOP_PRODUCTS_LIMIT),
    byServiceType: tally(paid.map((o) => ({ key: o.serviceType, revenue: o.totalAmount }))),
    byChannel: tally(paid.map((o) => ({ key: o.channel, revenue: o.totalAmount }))),
    byPaymentMethod: tally(
      paid.map((o) => ({ key: o.paymentMethod ?? "unspecified", revenue: o.totalAmount })),
    ),
  };
}
