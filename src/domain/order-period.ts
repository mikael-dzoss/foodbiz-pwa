import { z } from "zod";
import { extractDate, dateRangeSchema, type DateRange } from "./kpis";

export const ORDERS_DEFAULT_PERIOD_COOKIE = "foodbiz_orders_default_period";

export const DEFAULT_ORDER_PERIOD_PRESETS = ["today", "this_week", "this_month", "all"] as const;
export const DEFAULT_ORDER_PERIOD_PRESET = "this_week" as const;

export const defaultOrderPeriodSchema = z.enum(DEFAULT_ORDER_PERIOD_PRESETS);
export type DefaultOrderPeriodPreset = z.infer<typeof defaultOrderPeriodSchema>;

/** Parses a stored default-period cookie value, falling back to `this_week` on missing or invalid input. */
export function parseDefaultOrderPeriod(raw: string | undefined | null): DefaultOrderPeriodPreset {
  const parsed = defaultOrderPeriodSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_ORDER_PERIOD_PRESET;
}

export const orderPeriodPresetSchema = z.enum([
  "today",
  "this_week",
  "this_month",
  "all",
  "since",
  "between",
]);

export type OrderPeriodPreset = z.infer<typeof orderPeriodPresetSchema>;

const dateOnlySchema = z.iso.date();

export const orderPeriodInputSchema = z.union([
  z.object({
    preset: defaultOrderPeriodSchema.default(DEFAULT_ORDER_PERIOD_PRESET),
  }),
  z.object({
    preset: z.literal("since"),
    sinceDate: dateOnlySchema,
  }),
  z
    .object({
      preset: z.literal("between"),
      startDate: dateOnlySchema,
      endDate: dateOnlySchema,
    })
    .refine((range) => range.startDate <= range.endDate, {
      error: "startDate must be before or equal to endDate",
      path: ["endDate"],
    }),
]);

export type OrderPeriodInput = z.input<typeof orderPeriodInputSchema>;
export type OrderPeriod = z.output<typeof orderPeriodInputSchema>;

function formatDateUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDaysUtc(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

/** Resolves an orders period on the business calendar. Domain code never reads the clock. */
export function resolveOrderDateRange(
  input: OrderPeriodInput | undefined,
  referenceDate: string | Date,
  timeZone: string,
): DateRange | null {
  const period = orderPeriodInputSchema.parse(input ?? {});
  const businessToday = extractDate(referenceDate, timeZone);
  const [year, month, day] = businessToday.split("-").map(Number);
  const referenceUtc = new Date(Date.UTC(year, month - 1, day));

  switch (period.preset) {
    case "all":
      return null;
    case "today":
      return { startDate: businessToday, endDate: businessToday };
    case "this_week": {
      const daysFromMonday = (referenceUtc.getUTCDay() + 6) % 7;
      const monday = addDaysUtc(referenceUtc, -daysFromMonday);
      return {
        startDate: formatDateUtc(monday),
        endDate: formatDateUtc(addDaysUtc(monday, 6)),
      };
    }
    case "this_month":
      return {
        startDate: formatDateUtc(new Date(Date.UTC(year, month - 1, 1))),
        endDate: formatDateUtc(new Date(Date.UTC(year, month, 0))),
      };
    case "since":
      return dateRangeSchema.parse({ startDate: period.sinceDate, endDate: businessToday });
    case "between":
      return dateRangeSchema.parse({ startDate: period.startDate, endDate: period.endDate });
  }
}
