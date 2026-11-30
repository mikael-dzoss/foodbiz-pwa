"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui";
import { Input } from "@/components/ui/input";
import type { OrderPeriod, OrderPeriodPreset } from "@/domain";
import type { OrdersDictionary } from "@/domain/i18n";

const PRESETS: readonly OrderPeriodPreset[] = [
  "today",
  "this_week",
  "this_month",
  "all",
  "since",
  "between",
];

interface OrderPeriodPickerProps {
  initialPeriod: OrderPeriod;
  today: string;
  labels: OrdersDictionary["period"];
  /** Controlled draft value; when provided with `onChange`, taps update draft state without navigating. */
  value?: OrderPeriod;
  onChange?: (nextPeriod: OrderPeriod) => void;
}

export function OrderPeriodPicker({
  initialPeriod,
  today,
  labels,
  value,
  onChange,
}: OrderPeriodPickerProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = React.useTransition();
  const [pendingPeriod, setPendingPeriod] = React.useState(initialPeriod);
  const isControlled = value !== undefined && onChange !== undefined;
  const period = isControlled ? value : isPending ? pendingPeriod : initialPeriod;

  const navigate = (nextPeriod: OrderPeriod) => {
    if (isControlled) {
      onChange(nextPeriod);
      return;
    }

    const params = new URLSearchParams(searchParams.toString());
    params.set("period", nextPeriod.preset);
    params.delete("since");
    params.delete("from");
    params.delete("to");

    if (nextPeriod.preset === "since") params.set("since", nextPeriod.sinceDate);
    if (nextPeriod.preset === "between") {
      params.set("from", nextPeriod.startDate);
      params.set("to", nextPeriod.endDate);
    }

    setPendingPeriod(nextPeriod);
    startTransition(() => {
      router.replace(`/manage/orders?${params.toString()}`, { scroll: false });
    });
  };

  const selectPreset = (preset: OrderPeriodPreset) => {
    if (preset === "since") {
      navigate({
        preset,
        sinceDate: period.preset === "since" ? period.sinceDate : today,
      });
      return;
    }
    if (preset === "between") {
      navigate({
        preset,
        startDate: period.preset === "between" ? period.startDate : today,
        endDate: period.preset === "between" ? period.endDate : today,
      });
      return;
    }
    navigate({ preset });
  };

  return (
    <div className="flex flex-col gap-2" data-testid="order-period-picker">
      <Tabs
        value={period.preset}
        onValueChange={(value) => selectPreset(value as OrderPeriodPreset)}
      >
        <TabsList
          aria-label={labels.pickerLabel}
          className="no-scrollbar h-auto w-full min-w-0 justify-start gap-2 overflow-x-auto rounded-none bg-transparent p-0 py-1"
        >
          {PRESETS.map((preset) => (
            <TabsTrigger
              key={preset}
              value={preset}
              disabled={isPending}
              data-testid={`order-period-tab-${preset}`}
              className="border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground data-[state=active]:border-primary data-[state=active]:bg-primary data-[state=active]:text-primary-foreground min-h-9 rounded-full border px-3.5 py-1.5 text-xs font-medium whitespace-nowrap shadow-none transition-all active:scale-95 data-[state=active]:shadow-none"
            >
              {
                labels[
                  preset === "this_week"
                    ? "thisWeek"
                    : preset === "this_month"
                      ? "thisMonth"
                      : preset
                ]
              }
            </TabsTrigger>
          ))}
        </TabsList>
        {/* Empty panel so TabsTrigger's aria-controls resolves to a real element (axe
            aria-valid-attr-value); the picker filters the list below, it doesn't switch
            in-place content. */}
        <TabsContent value={period.preset} className="hidden" />
      </Tabs>

      {period.preset === "since" && (
        <label className="text-muted-foreground flex min-w-0 flex-col gap-1 text-xs">
          <span>{labels.sinceDate}</span>
          <Input
            type="date"
            value={period.sinceDate}
            max={today}
            disabled={isPending}
            onChange={(event) =>
              navigate({ preset: "since", sinceDate: event.currentTarget.value })
            }
            aria-label={labels.sinceDate}
            className="h-11"
            data-testid="order-period-since-date"
          />
        </label>
      )}

      {period.preset === "between" && (
        <div className="grid grid-cols-2 gap-2">
          <label className="text-muted-foreground flex min-w-0 flex-col gap-1 text-xs">
            <span>{labels.fromDate}</span>
            <Input
              type="date"
              value={period.startDate}
              max={period.endDate}
              disabled={isPending}
              onChange={(event) => {
                const startDate = event.currentTarget.value;
                navigate({
                  preset: "between",
                  startDate,
                  endDate: startDate > period.endDate ? startDate : period.endDate,
                });
              }}
              aria-label={labels.fromDate}
              className="h-11 min-w-0"
              data-testid="order-period-from-date"
            />
          </label>
          <label className="text-muted-foreground flex min-w-0 flex-col gap-1 text-xs">
            <span>{labels.toDate}</span>
            <Input
              type="date"
              value={period.endDate}
              min={period.startDate}
              disabled={isPending}
              onChange={(event) =>
                navigate({
                  preset: "between",
                  startDate: period.startDate,
                  endDate: event.currentTarget.value,
                })
              }
              aria-label={labels.toDate}
              className="h-11 min-w-0"
              data-testid="order-period-to-date"
            />
          </label>
        </div>
      )}
    </div>
  );
}
