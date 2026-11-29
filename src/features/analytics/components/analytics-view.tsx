"use client";

import Link from "next/link";
import { KPICard } from "@/components/ui/kpi-card";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useManagerLocale } from "@/components/i18n";
import { interpolate } from "@/domain/i18n";
import {
  type AnalyticsData,
  type AnalyticsPreset,
  type BreakdownRow,
  formatCalendarDate,
  formatMoney,
  formatPercent,
} from "@/domain";
import { cn } from "@/lib/utils";
import { TrendChart } from "./trend-chart";

const PRESETS: readonly AnalyticsPreset[] = [
  "last_7_days",
  "last_30_days",
  "this_month",
  "last_month",
  "custom",
];

export interface AnalyticsViewProps {
  data: AnalyticsData;
  className?: string;
}

export function AnalyticsView({ data, className }: AnalyticsViewProps) {
  const { locale, dict } = useManagerLocale();
  const t = dict.analytics;
  const bucketWord = data.bucket === "day" ? t.trend.daily : t.trend.weekly;
  const hasActivity = data.trend.some((p) => p.revenue > 0 || p.costs > 0);
  const from = formatCalendarDate(data.period.startDate, locale);
  const to = formatCalendarDate(data.period.endDate, locale);

  const bucketLabel = (start: string) =>
    data.bucket === "day"
      ? formatCalendarDate(start, locale)
      : interpolate(t.trend.weekOf, { date: formatCalendarDate(start, locale) });

  return (
    <div className={cn("space-y-6 pb-12", className)} data-testid="analytics-view">
      <header className="space-y-3.5">
        <div>
          <h1 className="text-title-lg text-foreground">{t.title}</h1>
          <p className="text-muted-foreground text-xs font-normal">{t.subtitle}</p>
        </div>

        <nav aria-label={t.presetsLabel}>
          <ul className="flex scrollbar-none gap-2 overflow-x-auto py-1">
            {PRESETS.map((preset) => {
              const active = data.preset === preset;
              return (
                <li key={preset}>
                  <Link
                    href={
                      preset === "custom"
                        ? `/manage/analytics?period=custom&from=${data.period.startDate}&to=${data.period.endDate}`
                        : `/manage/analytics?period=${preset}`
                    }
                    aria-current={active ? "page" : undefined}
                    data-testid={`analytics-preset-${preset}`}
                    className={cn(
                      "focus-visible:ring-ring inline-flex min-h-9 items-center rounded-full border px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-all focus-visible:ring-2 focus-visible:outline-none active:scale-95",
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {t.presets[preset]}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <form
          method="get"
          action="/manage/analytics"
          className="flex flex-wrap items-end gap-3"
          data-testid="analytics-custom-form"
        >
          <input type="hidden" name="period" value="custom" />
          <label className="text-foreground flex flex-col gap-1 text-xs font-medium">
            {t.custom.from}
            <Input
              type="date"
              name="from"
              required
              defaultValue={data.period.startDate}
              data-testid="analytics-from"
            />
          </label>
          <label className="text-foreground flex flex-col gap-1 text-xs font-medium">
            {t.custom.to}
            <Input
              type="date"
              name="to"
              required
              defaultValue={data.period.endDate}
              data-testid="analytics-to"
            />
          </label>
          <Button type="submit" variant="outline" className="min-h-9" data-testid="analytics-apply">
            {t.custom.apply}
          </Button>
        </form>
        <p className="text-muted-foreground text-xs" data-testid="analytics-period">
          {from} – {to}
        </p>
      </header>

      <section aria-label={t.summaryLabel} className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <KPICard
          label={t.revenue}
          value={formatMoney(data.totals.revenue, locale)}
          data-testid="analytics-revenue"
        />
        <KPICard
          label={t.costs}
          value={formatMoney(data.totals.costs, locale)}
          data-testid="analytics-costs"
        />
        <KPICard
          label={t.profit}
          value={formatMoney(data.totals.profit, locale)}
          data-testid="analytics-profit"
        />
        <KPICard
          label={t.paidOrders}
          value={`${data.totals.paidOrderCount}`}
          data-testid="analytics-orders"
        />
      </section>

      <section aria-labelledby="analytics-trend-title" className="space-y-3">
        <h2 id="analytics-trend-title" className="text-title-sm text-foreground">
          {t.trend.title}
        </h2>
        <Card className="space-y-3 p-4">
          {hasActivity ? (
            <>
              <TrendChart
                points={data.trend}
                locale={locale}
                ariaLabel={interpolate(t.trend.chartLabel, { from, to, bucket: bucketWord })}
                series={{
                  revenue: t.revenue,
                  costs: t.costs,
                  profit: t.profit,
                  legend: t.trend.seriesLegend,
                }}
              />
              <details data-testid="trend-table-details">
                <summary className="text-primary focus-visible:ring-ring min-h-9 cursor-pointer rounded text-xs font-medium focus-visible:ring-2 focus-visible:outline-none">
                  {t.trend.showTable}
                </summary>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs" data-testid="trend-table">
                    <caption className="sr-only">
                      {interpolate(t.trend.tableCaption, { bucket: bucketWord })}
                    </caption>
                    <thead>
                      <tr className="text-muted-foreground text-left">
                        <th scope="col" className="py-1.5 pr-2 font-medium">
                          {t.trend.period}
                        </th>
                        <th scope="col" className="px-2 py-1.5 text-right font-medium">
                          {t.revenue}
                        </th>
                        <th scope="col" className="px-2 py-1.5 text-right font-medium">
                          {t.costs}
                        </th>
                        <th scope="col" className="py-1.5 pl-2 text-right font-medium">
                          {t.profit}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-border divide-y">
                      {data.trend.map((p) => (
                        <tr key={p.start}>
                          <th scope="row" className="py-1.5 pr-2 text-left font-normal">
                            {bucketLabel(p.start)}
                          </th>
                          <td className="px-2 py-1.5 text-right tabular-nums">
                            {formatMoney(p.revenue, locale)}
                          </td>
                          <td className="px-2 py-1.5 text-right tabular-nums">
                            {formatMoney(p.costs, locale)}
                          </td>
                          <td className="py-1.5 pl-2 text-right tabular-nums">
                            {formatMoney(p.profit, locale)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          ) : (
            <p className="text-muted-foreground py-6 text-center text-sm" data-testid="trend-empty">
              {t.trend.empty}
            </p>
          )}
        </Card>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section aria-labelledby="analytics-top-title" className="space-y-3">
          <h2 id="analytics-top-title" className="text-title-sm text-foreground">
            {t.topProducts.title}
          </h2>
          <Card className="p-4" data-testid="top-products">
            {data.topProducts.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t.topProducts.empty}</p>
            ) : (
              <ol className="divide-border divide-y">
                {data.topProducts.map((p, i) => (
                  <li
                    key={p.productId}
                    className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <span
                      aria-hidden="true"
                      className="bg-primary-soft text-primary-soft-foreground flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                    >
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-foreground truncate text-sm font-medium">{p.name}</p>
                      <p className="text-muted-foreground text-xs">
                        {interpolate(t.topProducts.unitsCount, { count: p.quantity })}
                      </p>
                    </div>
                    <span className="text-foreground text-sm font-medium tabular-nums">
                      {formatMoney(p.revenue, locale)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </section>

        <section aria-labelledby="analytics-breakdown-title" className="space-y-3">
          <h2 id="analytics-breakdown-title" className="text-title-sm text-foreground">
            {t.breakdowns.title}
          </h2>
          <Card className="space-y-5 p-4" data-testid="breakdowns">
            <Breakdown
              title={t.breakdowns.serviceType}
              rows={data.byServiceType}
              testId="breakdown-service-type"
            />
            <Breakdown
              title={t.breakdowns.channel}
              rows={data.byChannel}
              testId="breakdown-channel"
            />
            <Breakdown
              title={t.breakdowns.paymentMethod}
              rows={data.byPaymentMethod}
              testId="breakdown-payment-method"
            />
          </Card>
        </section>
      </div>
    </div>
  );
}

function Breakdown({
  title,
  rows,
  testId,
}: {
  title: string;
  rows: readonly BreakdownRow[];
  testId: string;
}) {
  const { locale, dict } = useManagerLocale();
  const t = dict.analytics.breakdowns;
  const total = rows.reduce((sum, r) => sum + r.revenue, 0);
  return (
    <div data-testid={testId}>
      <h3 className="text-foreground mb-2 text-xs font-semibold">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t.empty}</p>
      ) : (
        <ul className="space-y-2.5">
          {rows.map((row) => {
            const share = total > 0 ? (row.revenue / total) * 100 : 0;
            return (
              <li key={row.key}>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="text-foreground">{t.labels[row.key] ?? row.key}</span>
                  <span className="text-foreground font-medium tabular-nums">
                    {formatMoney(row.revenue, locale)}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <svg
                    aria-hidden="true"
                    className="h-1.5 min-w-0 flex-1"
                    preserveAspectRatio="none"
                  >
                    <rect width="100%" height="100%" rx="3" className="fill-muted" />
                    <rect width={`${share}%`} height="100%" rx="3" className="fill-primary" />
                  </svg>
                  <span className="text-muted-foreground shrink-0 text-right text-xs tabular-nums">
                    {formatPercent(share, locale)} ·{" "}
                    {interpolate(row.orders === 1 ? t.ordersOne : t.ordersOther, {
                      count: row.orders,
                    })}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
