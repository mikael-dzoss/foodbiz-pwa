"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { useManagerLocale } from "@/components/i18n";
import { useBusinessTimeZone } from "@/components/time/business-timezone";
import { resolveOrderDateRange, type OrderPeriod, type PaidStatus } from "@/domain";
import { interpolate } from "@/domain/i18n";
import { cn } from "@/lib/utils";
import type { EnrichedOrder } from "../order-data";
import { OrderPeriodPicker } from "./order-period-picker";

export type OrderStatusTab = "active" | "completed" | "cancelled";
export type ActiveOrderSubStatus = "NEW" | "CONFIRMED" | "PREPARING" | "READY";
export type OrderFulfilmentFilter = "delivery" | "pickup";

export interface AppliedOrderFilters {
  readonly period: OrderPeriod;
  readonly tab: OrderStatusTab;
  readonly statuses: readonly ActiveOrderSubStatus[];
  readonly payments: readonly PaidStatus[];
  readonly serviceTypes: readonly OrderFulfilmentFilter[];
}

export const DEFAULT_ORDER_PERIOD: OrderPeriod = { preset: "this_week" };

const STATUS_TABS: readonly OrderStatusTab[] = ["active", "completed", "cancelled"];
const ACTIVE_SUB_STATUSES: readonly ActiveOrderSubStatus[] = [
  "NEW",
  "CONFIRMED",
  "PREPARING",
  "READY",
];
const PAYMENT_OPTIONS: readonly PaidStatus[] = ["paid", "unpaid", "refunded"];
const FULFILMENT_OPTIONS: readonly OrderFulfilmentFilter[] = ["delivery", "pickup"];

export function areOrderPeriodsEqual(a: OrderPeriod, b: OrderPeriod): boolean {
  if (a.preset !== b.preset) return false;
  if (a.preset === "since" && b.preset === "since") {
    return a.sinceDate === b.sinceDate;
  }
  if (a.preset === "between" && b.preset === "between") {
    return a.startDate === b.startDate && a.endDate === b.endDate;
  }
  return true;
}

export function matchesOrderSearch(order: EnrichedOrder, searchQuery: string): boolean {
  if (searchQuery.trim().length === 0) return true;
  const q = searchQuery.trim().toLowerCase();
  const numStr = order.orderNumber ? String(order.orderNumber) : "";
  const matchesRef = numStr === q || `#${numStr}` === q || numStr.includes(q);
  const matchesName =
    order.guestName.toLowerCase().includes(q) ||
    Boolean(order.submittedName && order.submittedName.toLowerCase().includes(q));
  const matchesPhone = order.guestPhone ? order.guestPhone.toLowerCase().includes(q) : false;
  const matchesToken = order.trackingToken ? order.trackingToken.toLowerCase().includes(q) : false;
  return matchesRef || matchesName || matchesPhone || matchesToken;
}

function safeResolveDateRange(period: OrderPeriod, today: string, timeZone: string) {
  try {
    return resolveOrderDateRange(period, today, timeZone);
  } catch {
    return null;
  }
}

export function filterOrdersByCriteria(
  orders: readonly EnrichedOrder[],
  filters: Pick<AppliedOrderFilters, "tab" | "statuses" | "payments" | "serviceTypes">,
  searchQuery: string,
  dateRange?: { startDate: string; endDate: string } | null,
): EnrichedOrder[] {
  return orders.filter((order) => {
    if (filters.tab === "active") {
      if (!ACTIVE_SUB_STATUSES.includes(order.status as ActiveOrderSubStatus)) return false;
      if (
        filters.statuses.length > 0 &&
        !filters.statuses.includes(order.status as ActiveOrderSubStatus)
      ) {
        return false;
      }
    } else if (filters.tab === "completed") {
      if (order.status !== "COMPLETED") return false;
    } else if (order.status !== "CANCELLED") {
      return false;
    }

    if (filters.payments.length > 0 && !filters.payments.includes(order.paid)) {
      return false;
    }

    if (
      filters.serviceTypes.length > 0 &&
      !filters.serviceTypes.includes(order.serviceType as OrderFulfilmentFilter)
    ) {
      return false;
    }

    if (dateRange) {
      if (order.requestedDate < dateRange.startDate || order.requestedDate > dateRange.endDate) {
        return false;
      }
    }

    return matchesOrderSearch(order, searchQuery);
  });
}

function toggleValue<T extends string>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

interface FilterSectionProps {
  id: string;
  title: string;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

function FilterSection({ id, title, isOpen, onToggle, children }: FilterSectionProps) {
  return (
    <section className="border-border border-b py-3.5 last:border-b-0">
      <h3>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isOpen}
          aria-controls={`filter-section-${id}`}
          data-testid={`filter-section-toggle-${id}`}
          className="text-label-md text-foreground flex min-h-9 w-full items-center justify-between text-left"
        >
          <span>{title}</span>
          <ChevronDown
            className={cn(
              "text-muted-foreground h-4 w-4 transition-transform",
              isOpen && "rotate-180",
            )}
            aria-hidden="true"
          />
        </button>
      </h3>
      {isOpen && (
        <div id={`filter-section-${id}`} className="pt-2.5" data-testid={`filter-section-${id}`}>
          {children}
        </div>
      )}
    </section>
  );
}

export interface OrderFilterSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  applied: AppliedOrderFilters;
  defaultPeriod?: OrderPeriod;
  orders: readonly EnrichedOrder[];
  searchQuery: string;
  today: string;
  onApply: (next: AppliedOrderFilters) => void;
}

export function OrderFilterSheet({
  open,
  onOpenChange,
  applied,
  defaultPeriod = DEFAULT_ORDER_PERIOD,
  orders,
  searchQuery,
  today,
  onApply,
}: OrderFilterSheetProps) {
  const { dict } = useManagerLocale();
  const timeZone = useBusinessTimeZone();
  const t = dict.orders;

  const [prevOpen, setPrevOpen] = React.useState(open);
  const [draft, setDraft] = React.useState<AppliedOrderFilters>(applied);
  const [openSections, setOpenSections] = React.useState({
    date: true,
    status: true,
    payment: true,
    fulfilment: true,
  });

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setDraft(applied);
    }
  }

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleResetAll = () => {
    setDraft((prev) => ({
      ...prev,
      period: defaultPeriod,
      statuses: [],
      payments: [],
      serviceTypes: [],
    }));
  };

  const handleApply = () => {
    onApply(draft);
    onOpenChange(false);
  };

  const liveCount = React.useMemo(() => {
    const dateRange = safeResolveDateRange(draft.period, today, timeZone);
    return filterOrdersByCriteria(orders, draft, searchQuery, dateRange).length;
  }, [orders, draft, searchQuery, today, timeZone]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="mx-auto max-w-lg p-0"
        data-testid="orders-filter-sheet"
      >
        <SheetHeader className="border-border border-b px-5 pt-4 pr-12 pb-3">
          <div className="flex items-center justify-between gap-2">
            <SheetTitle>{t.filterSheet.title}</SheetTitle>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleResetAll}
              aria-label={t.filterSheet.resetAllLabel}
              className="text-primary h-9 px-2.5 text-xs font-semibold"
              data-testid="orders-filter-reset"
            >
              {t.filterSheet.resetAll}
            </Button>
          </div>
          <SheetDescription className="sr-only">{t.filterSheet.description}</SheetDescription>
        </SheetHeader>

        <div className="px-5 py-1">
          <FilterSection
            id="date"
            title={t.filterSheet.sections.date}
            isOpen={openSections.date}
            onToggle={() => toggleSection("date")}
          >
            <React.Suspense fallback={<div className="h-9" aria-hidden="true" />}>
              <OrderPeriodPicker
                initialPeriod={applied.period}
                today={today}
                labels={t.period}
                value={draft.period}
                onChange={(nextPeriod) => setDraft((prev) => ({ ...prev, period: nextPeriod }))}
              />
            </React.Suspense>
          </FilterSection>

          <FilterSection
            id="status"
            title={t.filterSheet.sections.status}
            isOpen={openSections.status}
            onToggle={() => toggleSection("status")}
          >
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-wrap gap-2">
                {STATUS_TABS.map((tab) => {
                  const selected = draft.tab === tab;
                  return (
                    <Button
                      key={tab}
                      type="button"
                      size="sm"
                      variant={selected ? "default" : "outline"}
                      aria-pressed={selected}
                      onClick={() => setDraft((prev) => ({ ...prev, tab }))}
                      className="h-9 min-h-9 rounded-full px-3.5 text-xs font-medium"
                      data-testid={`filter-status-tab-${tab}`}
                    >
                      {t.tabs[tab]}
                    </Button>
                  );
                })}
              </div>

              {draft.tab === "active" && (
                <div className="flex flex-wrap gap-2" data-testid="filter-substatus-group">
                  {ACTIVE_SUB_STATUSES.map((status) => {
                    const selected = draft.statuses.includes(status);
                    return (
                      <Button
                        key={status}
                        type="button"
                        size="sm"
                        variant={selected ? "default" : "outline"}
                        aria-pressed={selected}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            statuses: toggleValue(prev.statuses, status),
                          }))
                        }
                        className="h-9 min-h-9 rounded-full px-3 text-xs font-medium"
                        data-testid={`filter-substatus-${status}`}
                      >
                        {t.status[status]}
                      </Button>
                    );
                  })}
                </div>
              )}
            </div>
          </FilterSection>

          <FilterSection
            id="payment"
            title={t.filterSheet.sections.payment}
            isOpen={openSections.payment}
            onToggle={() => toggleSection("payment")}
          >
            <div className="flex flex-wrap gap-2">
              {PAYMENT_OPTIONS.map((payment) => {
                const selected = draft.payments.includes(payment);
                return (
                  <Button
                    key={payment}
                    type="button"
                    size="sm"
                    variant={selected ? "default" : "outline"}
                    aria-pressed={selected}
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        payments: toggleValue(prev.payments, payment),
                      }))
                    }
                    className="h-9 min-h-9 rounded-full px-3.5 text-xs font-medium"
                    data-testid={`filter-payment-${payment}`}
                  >
                    {t.payment[payment]}
                  </Button>
                );
              })}
            </div>
          </FilterSection>

          <FilterSection
            id="fulfilment"
            title={t.filterSheet.sections.fulfilment}
            isOpen={openSections.fulfilment}
            onToggle={() => toggleSection("fulfilment")}
          >
            <div className="flex flex-wrap gap-2">
              {FULFILMENT_OPTIONS.map((serviceType) => {
                const selected = draft.serviceTypes.includes(serviceType);
                return (
                  <Button
                    key={serviceType}
                    type="button"
                    size="sm"
                    variant={selected ? "default" : "outline"}
                    aria-pressed={selected}
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        serviceTypes: toggleValue(prev.serviceTypes, serviceType),
                      }))
                    }
                    className="h-9 min-h-9 rounded-full px-3.5 text-xs font-medium"
                    data-testid={`filter-fulfilment-${serviceType}`}
                  >
                    {t.service[serviceType]}
                  </Button>
                );
              })}
            </div>
          </FilterSection>
        </div>

        <SheetFooter className="mx-0 px-5">
          <Button
            type="button"
            onClick={handleApply}
            aria-live="polite"
            aria-atomic="true"
            className="h-11 w-full rounded-xl text-sm font-semibold"
            data-testid="orders-filter-apply"
          >
            {interpolate(liveCount === 1 ? t.filterSheet.applyOne : t.filterSheet.applyOther, {
              count: liveCount,
            })}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
