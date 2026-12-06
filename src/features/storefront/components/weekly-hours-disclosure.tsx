"use client";

import { Fragment, useId, useState } from "react";
import { ChevronDown, ChevronUp, Clock } from "lucide-react";
import type { SupportedLocale } from "@/domain/i18n";
import { formatWeeklyHours, type DayKey, type WeeklyHours } from "@/domain/opening-hours";
import { DEFAULT_TIMEZONE, getZonedDay } from "@/domain/timezone";
import { useZonedToday } from "@/components/time/business-timezone";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const WEEKDAY_TO_DAY_KEY: readonly DayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function capitalizeLabel(label: string, locale: SupportedLocale): string {
  if (!label) return label;
  return label[0].toLocaleUpperCase(locale) + label.slice(1);
}

export interface WeeklyHoursListProps {
  weekly: WeeklyHours;
  locale: SupportedLocale;
  timeZone?: string;
  now?: Date;
  closedLabel: string;
  todayLabel: string;
  id?: string;
  className?: string;
  "data-testid"?: string;
}

/**
 * 7-day weekly opening hours list (Mon–Sun) with today highlighted and overnight `(+1)` ranges
 * formatted via `formatWeeklyHours`. Shared by the inline disclosure and ordering details dialog.
 */
export function WeeklyHoursList({
  weekly,
  locale,
  timeZone = DEFAULT_TIMEZONE,
  now,
  closedLabel,
  todayLabel,
  id,
  className,
  "data-testid": testId = "weekly-hours-disclosure",
}: WeeklyHoursListProps) {
  const clientToday = useZonedToday(timeZone);
  const todayIso = now ? getZonedDay(now, timeZone) : clientToday;
  const todayDayKey: DayKey | null = todayIso
    ? (WEEKDAY_TO_DAY_KEY[new Date(`${todayIso}T12:00:00Z`).getUTCDay()] ?? null)
    : null;

  const days = formatWeeklyHours(weekly, locale);

  return (
    <ul id={id} data-testid={`${testId}-list`} className={cn("mt-2 space-y-1 text-xs", className)}>
      {days.map((entry) => {
        const isToday = todayDayKey === entry.day;
        const isClosed = entry.closed || entry.ranges.length === 0;
        return (
          <li
            key={entry.day}
            data-testid={`${testId}-row-${entry.day}`}
            data-today={isToday ? "true" : undefined}
            className={cn(
              "flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 rounded-lg px-2 py-1.5",
              isToday && "bg-primary/10",
            )}
          >
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className={cn("text-foreground", isToday ? "font-semibold" : "font-medium")}>
                {capitalizeLabel(entry.label, locale)}
              </span>
              {isToday && (
                <Badge
                  variant="default"
                  data-testid={`${testId}-today-badge`}
                  className="text-micro px-1.5 py-0.5 font-semibold"
                >
                  {todayLabel}
                </Badge>
              )}
            </span>
            <span
              className={cn(
                "ml-auto flex min-w-0 flex-wrap justify-end gap-x-1 text-right tabular-nums",
                isClosed
                  ? "text-muted-foreground italic"
                  : isToday
                    ? "text-foreground font-semibold"
                    : "text-muted-foreground",
              )}
            >
              {isClosed
                ? closedLabel
                : entry.ranges.map((range, idx) => (
                    <Fragment key={range}>
                      {idx > 0 && <span aria-hidden="true">·</span>}
                      <span className="whitespace-nowrap">{range}</span>
                    </Fragment>
                  ))}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export interface WeeklyHoursDisclosureProps {
  weekly: WeeklyHours;
  locale: SupportedLocale;
  timeZone?: string;
  now?: Date;
  expandLabel: string;
  collapseLabel: string;
  closedLabel: string;
  todayLabel: string;
  showLeadingClock?: boolean;
  className?: string;
  "data-testid"?: string;
}

/**
 * Collapsible 7-day weekly opening hours table (Mon–Sun) with today highlighted and overnight
 * `(+1)` ranges formatted via `formatWeeklyHours`.
 */
export function WeeklyHoursDisclosure({
  weekly,
  locale,
  timeZone = DEFAULT_TIMEZONE,
  now,
  expandLabel,
  collapseLabel,
  closedLabel,
  todayLabel,
  showLeadingClock = false,
  className,
  "data-testid": testId = "weekly-hours-disclosure",
}: WeeklyHoursDisclosureProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div className={cn("min-w-0", className)} data-testid={testId}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((prev) => !prev)}
        data-testid={`${testId}-toggle`}
        className="text-primary hover:text-primary/80 focus-visible:ring-ring text-label-sm inline-flex min-h-9 cursor-pointer touch-manipulation items-center gap-1.5 rounded-md py-1 transition-colors focus-visible:ring-2 focus-visible:outline-hidden motion-reduce:transition-none"
      >
        {showLeadingClock && <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
        <span>{open ? collapseLabel : expandLabel}</span>
        {open ? (
          <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
      </button>

      {open && (
        <WeeklyHoursList
          id={panelId}
          weekly={weekly}
          locale={locale}
          timeZone={timeZone}
          now={now}
          closedLabel={closedLabel}
          todayLabel={todayLabel}
          data-testid={testId}
        />
      )}
    </div>
  );
}
