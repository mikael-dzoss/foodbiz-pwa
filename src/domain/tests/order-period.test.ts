import { describe, expect, it } from "vitest";
import {
  defaultOrderPeriodSchema,
  orderPeriodInputSchema,
  orderPeriodPresetSchema,
  ORDERS_DEFAULT_PERIOD_COOKIE,
  parseDefaultOrderPeriod,
  resolveOrderDateRange,
} from "../order-period";

describe("order period", () => {
  it("validates the supported presets", () => {
    expect(orderPeriodPresetSchema.safeParse("this_week").success).toBe(true);
    expect(orderPeriodPresetSchema.safeParse("last_7_days").success).toBe(false);
  });

  it("uses the business day in the supplied time zone", () => {
    expect(
      resolveOrderDateRange(
        { preset: "today" },
        new Date("2026-10-15T00:30:00.000Z"),
        "America/Los_Angeles",
      ),
    ).toEqual({ startDate: "2026-10-14", endDate: "2026-10-14" });
  });

  it("resolves an ISO Monday-to-Sunday week", () => {
    expect(
      resolveOrderDateRange(
        { preset: "this_week" },
        new Date("2026-10-18T12:30:00.000Z"),
        "Pacific/Auckland",
      ),
    ).toEqual({ startDate: "2026-10-19", endDate: "2026-10-25" });
  });

  it("resolves the full business calendar month", () => {
    expect(
      resolveOrderDateRange({ preset: "this_month" }, "2026-02-15", "Pacific/Auckland"),
    ).toEqual({ startDate: "2026-02-01", endDate: "2026-02-28" });
  });

  it("supports all, since and between", () => {
    expect(resolveOrderDateRange({ preset: "all" }, "2026-10-15", "UTC")).toBeNull();
    expect(
      resolveOrderDateRange({ preset: "since", sinceDate: "2026-10-10" }, "2026-10-15", "UTC"),
    ).toEqual({ startDate: "2026-10-10", endDate: "2026-10-15" });
    expect(
      resolveOrderDateRange(
        { preset: "between", startDate: "2026-10-03", endDate: "2026-10-12" },
        "2026-10-15",
        "UTC",
      ),
    ).toEqual({ startDate: "2026-10-03", endDate: "2026-10-12" });
  });

  it("defaults to this week when the period is omitted", () => {
    expect(resolveOrderDateRange(undefined, "2026-10-15", "UTC")).toEqual({
      startDate: "2026-10-12",
      endDate: "2026-10-18",
    });
  });

  it("rejects malformed or incomplete custom ranges", () => {
    expect(
      orderPeriodInputSchema.safeParse({ preset: "since", sinceDate: "10/10/2026" }).success,
    ).toBe(false);
    expect(orderPeriodInputSchema.safeParse({ preset: "since" }).success).toBe(false);
    expect(
      orderPeriodInputSchema.safeParse({ preset: "since", sinceDate: "2026-02-30" }).success,
    ).toBe(false);
    expect(
      orderPeriodInputSchema.safeParse({
        preset: "between",
        startDate: "2026-10-12",
        endDate: "2026-10-03",
      }).success,
    ).toBe(false);
  });

  it("validates defaultOrderPeriodSchema subset and excludes date-requiring presets", () => {
    expect(ORDERS_DEFAULT_PERIOD_COOKIE).toBe("foodbiz_orders_default_period");
    for (const preset of ["today", "this_week", "this_month", "all"]) {
      expect(defaultOrderPeriodSchema.safeParse(preset).success).toBe(true);
    }
    for (const invalid of ["since", "between", "last_7_days", "", undefined, null]) {
      expect(defaultOrderPeriodSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it("parses default period cookie values and falls back to this_week on missing or invalid input", () => {
    expect(parseDefaultOrderPeriod("today")).toBe("today");
    expect(parseDefaultOrderPeriod("this_week")).toBe("this_week");
    expect(parseDefaultOrderPeriod("this_month")).toBe("this_month");
    expect(parseDefaultOrderPeriod("all")).toBe("all");
    expect(parseDefaultOrderPeriod(undefined)).toBe("this_week");
    expect(parseDefaultOrderPeriod(null)).toBe("this_week");
    expect(parseDefaultOrderPeriod("")).toBe("this_week");
    expect(parseDefaultOrderPeriod("since")).toBe("this_week");
    expect(parseDefaultOrderPeriod("between")).toBe("this_week");
    expect(parseDefaultOrderPeriod("garbage")).toBe("this_week");
  });
});
