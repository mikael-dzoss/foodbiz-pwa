"use client";

import { useId, useRef } from "react";
import { AlertCircle, Plus, Trash2 } from "lucide-react";
import { interpolate } from "@/domain/i18n";
import {
  MAX_RANGES_PER_DAY,
  OVERNIGHT_MAX_CLOSE,
  dayRangesSchema,
  isOvernightRange,
  type TimeRange,
} from "@/domain/opening-hours";
import { Button, NativeSelect } from "@/components/ui";

export interface DayRangesEditorLabels {
  openTimeLabel: string;
  closeTimeLabel: string;
  addRange: string;
  removeRangeAria: string;
  rangeAria: string;
  errorCloseAfterOpen: string;
  errorRangeOverlap: string;
  errorMaxRanges: string;
  errorOvernight: string;
  errorInvalidTime: string;
}

export const DEFAULT_OPEN_RANGE: TimeRange = { open: "09:00", close: "18:00" };

function buildStepTimes(includeEndOfDay: boolean): readonly string[] {
  const times: string[] = [];
  for (let minutes = 0; minutes < 24 * 60; minutes += 15) {
    const h = String(Math.floor(minutes / 60)).padStart(2, "0");
    const m = String(minutes % 60).padStart(2, "0");
    times.push(`${h}:${m}`);
  }
  if (includeEndOfDay) {
    times.push("24:00");
  }
  return times;
}

const OPEN_TIME_OPTIONS = buildStepTimes(false);
const CLOSE_TIME_OPTIONS = buildStepTimes(true);
/** Close times (next morning) offered on the last range of a day: 00:30 to 06:00 every 30 min. */
const OVERNIGHT_CLOSE_OPTIONS = buildStepTimes(false).filter(
  (t) => t >= "00:30" && t <= OVERNIGHT_MAX_CLOSE && t.endsWith("0"),
);

interface CloseOption {
  value: string;
  label: string;
}

/**
 * Close choices for a range opening at `open`: same-day times after it, and, on the last range
 * only, the next-morning times marked "(+1)". The current value is always kept so an invalid draft
 * stays visible instead of silently changing.
 */
function closeOptionsFor(open: string, current: string, isLast: boolean): CloseOption[] {
  const sameDay = CLOSE_TIME_OPTIONS.filter((t) => t > open);
  const overnight = isLast ? OVERNIGHT_CLOSE_OPTIONS.filter((t) => t < open) : [];
  const options: CloseOption[] = [
    ...sameDay.map((t) => ({ value: t, label: t })),
    ...overnight.map((t) => ({ value: t, label: `${t} (+1)` })),
  ];
  if (current && !options.some((o) => o.value === current)) {
    options.push({ value: current, label: current });
  }
  return options;
}

function optionsWithCurrent(base: readonly string[], current: string): readonly string[] {
  if (!current || base.includes(current)) return base;
  return [...base, current].toSorted((a, b) => a.localeCompare(b));
}

export function cloneRanges(ranges: readonly TimeRange[]): TimeRange[] {
  return ranges.map((r) => ({ open: r.open, close: r.close }));
}

function parseMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

function formatMinutes(total: number): string {
  const clamped = Math.min(24 * 60, Math.max(0, total));
  const h = String(Math.floor(clamped / 60)).padStart(2, "0");
  const m = String(clamped % 60).padStart(2, "0");
  return `${h}:${m}`;
}

export interface NextDefaultRangeResult {
  range: TimeRange;
  index: number;
}

const STEP_MINUTES = 15;

function stepAfter(minutes: number): number {
  return Math.floor(minutes / STEP_MINUTES) * STEP_MINUTES + STEP_MINUTES;
}

function stepBefore(minutes: number): number {
  return Math.ceil(minutes / STEP_MINUTES) * STEP_MINUTES - STEP_MINUTES;
}

/**
 * Picks a valid default range and insertion index for "Add range", aligned to the 15-minute
 * options. When the last range is overnight (or ends too late to append after), inserts in the
 * latest free daytime gap before it so the overnight range stays last; returns `null` when the
 * day is already at `MAX_RANGES_PER_DAY` or no valid non-touching gap exists.
 */
export function nextDefaultRange(
  existing: readonly TimeRange[],
  minOpenAfter?: string,
): NextDefaultRangeResult | null {
  if (existing.length >= MAX_RANGES_PER_DAY) return null;
  if (existing.length === 0) {
    return { range: { ...DEFAULT_OPEN_RANGE }, index: 0 };
  }

  const last = existing[existing.length - 1];
  if (!isOvernightRange(last)) {
    const lastClose = parseMinutes(last.close);
    if (lastClose <= 15 * 60) {
      return { range: { open: "18:00", close: "22:00" }, index: existing.length };
    }
    if (lastClose <= 22 * 60) {
      const open = Math.floor(lastClose / STEP_MINUTES) * STEP_MINUTES + 60;
      const close = Math.min(24 * 60, open + 120);
      if (open < close) {
        return {
          range: { open: formatMinutes(open), close: formatMinutes(close) },
          index: existing.length,
        };
      }
    }
    if (lastClose < 23 * 60 + 45) {
      const open = stepAfter(lastClose);
      if (open < 24 * 60) {
        return { range: { open: formatMinutes(open), close: "24:00" }, index: existing.length };
      }
    }
  }

  // Overnight last range (or daytime range ending at >= 23:45): find the latest free daytime gap.
  for (let index = existing.length - 1; index >= 0; index--) {
    const prev = index > 0 ? existing[index - 1] : null;
    const next = existing[index];
    const minOpen = prev
      ? stepAfter(parseMinutes(prev.close))
      : minOpenAfter
        ? stepAfter(parseMinutes(minOpenAfter))
        : 0;
    const maxClose = stepBefore(parseMinutes(next.open));
    if (maxClose - minOpen >= STEP_MINUTES) {
      const close = maxClose;
      const open = Math.max(minOpen, close - 120);
      return { range: { open: formatMinutes(open), close: formatMinutes(close) }, index };
    }
  }

  return null;
}

/** Returns a new ordered ranges array with `nextDefaultRange` inserted, or `null` if none fits. */
export function insertDefaultRange(
  existing: readonly TimeRange[],
  minOpenAfter?: string,
): TimeRange[] | null {
  const next = nextDefaultRange(existing, minOpenAfter);
  if (!next) return null;
  const cloned = cloneRanges(existing);
  return [...cloned.slice(0, next.index), next.range, ...cloned.slice(next.index)];
}

export interface RangeValidationError {
  openInvalid: boolean;
  closeInvalid: boolean;
  messages: string[];
}

/** Classifies one zod issue on a range (`field`) into the localized per-range error entry. */
export function addRangeIssue(
  target: Map<number, RangeValidationError>,
  rangeIndex: number,
  field: unknown,
  code: string,
  labels: DayRangesEditorLabels,
  issueMessage?: string,
): void {
  const existing = target.get(rangeIndex) ?? {
    openInvalid: false,
    closeInvalid: false,
    messages: [],
  };
  let message: string;
  if (field === "close" && code === "custom") {
    // Overnight-structure issues (not last / runs into next day) vs. a plain close <= open.
    message =
      issueMessage?.toLowerCase().includes("overnight") || issueMessage?.includes("last range")
        ? labels.errorOvernight
        : labels.errorCloseAfterOpen;
    existing.closeInvalid = true;
  } else if (field === "open" && code === "custom") {
    message = labels.errorRangeOverlap;
    existing.openInvalid = true;
  } else {
    message = labels.errorInvalidTime;
    if (field === "open") existing.openInvalid = true;
    if (field === "close") existing.closeInvalid = true;
  }
  if (!existing.messages.includes(message)) existing.messages.push(message);
  target.set(rangeIndex, existing);
}

/** Localized day-level message (too many ranges / malformed) for a non-range issue. */
export function dayIssueMessage(code: string, labels: DayRangesEditorLabels): string {
  return code === "too_big" ? labels.errorMaxRanges : labels.errorInvalidTime;
}

/** Validates one day's ranges against `dayRangesSchema` with localized messages. */
export function buildRangesValidation(
  ranges: readonly TimeRange[],
  labels: DayRangesEditorLabels,
): { rangeErrors: Map<number, RangeValidationError>; dayErrors: string[] } {
  const rangeErrors = new Map<number, RangeValidationError>();
  const dayErrors: string[] = [];
  const parsed = dayRangesSchema.safeParse(ranges);
  if (parsed.success) return { rangeErrors, dayErrors };
  for (const issue of parsed.error.issues) {
    const [index, field] = issue.path;
    if (typeof index === "number") {
      addRangeIssue(rangeErrors, index, field, issue.code, labels, issue.message);
    } else {
      const message = dayIssueMessage(issue.code, labels);
      if (!dayErrors.includes(message)) dayErrors.push(message);
    }
  }
  return { rangeErrors, dayErrors };
}

export interface DayRangesEditorProps {
  ranges: readonly TimeRange[];
  rangeErrors: ReadonlyMap<number, RangeValidationError>;
  dayErrors: readonly string[];
  /** Test-id suffix and id namespace (e.g. a day key, `every_day`, or `exception`). */
  groupId: string;
  /** Human label of the day/group, used in accessible names. */
  groupLabel: string;
  labels: DayRangesEditorLabels;
  disabled?: boolean;
  /** Render the top divider above the first range row (true when preceded by a day header). */
  showDivider?: boolean;
  /**
   * Fewest ranges the editor lets you leave (default 0). The weekly editor passes 1: an open day
   * always has a range, and its Switch is the only way to close it.
   */
  minRanges?: number;
  /** Latest overnight close spilling in from the previous day; new ranges stay strictly after it. */
  minOpenAfter?: string;
  onRangeChange: (rangeIndex: number, field: "open" | "close", value: string) => void;
  onAddRange: () => void;
  onRemoveRange: (rangeIndex: number) => void;
}

/** Open/close range rows with add/remove and inline errors; shared by weekly and exception editors. */
export function DayRangesEditor({
  ranges,
  rangeErrors,
  dayErrors,
  groupId,
  groupLabel,
  labels,
  disabled = false,
  showDivider = true,
  minRanges = 0,
  minOpenAfter,
  onRangeChange,
  onAddRange,
  onRemoveRange,
}: DayRangesEditorProps) {
  const baseId = useId();
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const canRemove = ranges.length > minRanges;
  const canAddRange = nextDefaultRange(ranges, minOpenAfter) !== null;

  // The removed row's button unmounts with it: move focus to the row above (or the new first row),
  // or to "Add range" when no row is left, so keyboard users keep their place.
  const handleRemove = (rangeIndex: number) => {
    onRemoveRange(rangeIndex);
    const targetIndex = Math.max(rangeIndex - 1, 0);
    const targetId = `${baseId}-${groupId}-${targetIndex}-open`;
    requestAnimationFrame(() => {
      const target = ranges.length > 1 ? document.getElementById(targetId) : addButtonRef.current;
      target?.focus();
    });
  };
  return (
    <div className={showDivider ? "border-border/60 mt-3 space-y-3 border-t pt-3" : "space-y-3"}>
      {ranges.map((range, rangeIndex) => {
        const err = rangeErrors.get(rangeIndex);
        const openId = `${baseId}-${groupId}-${rangeIndex}-open`;
        const closeId = `${baseId}-${groupId}-${rangeIndex}-close`;
        const errorId = err ? `${baseId}-${groupId}-${rangeIndex}-error` : undefined;
        const openOptions = optionsWithCurrent(OPEN_TIME_OPTIONS, range.open);
        const closeOptions = closeOptionsFor(
          range.open,
          range.close,
          rangeIndex === ranges.length - 1,
        );

        return (
          <div key={rangeIndex} className="space-y-1.5">
            <div className="grid grid-cols-[minmax(0,9fr)_minmax(0,13fr)_auto] items-end gap-1.5 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] sm:gap-2">
              <div className="min-w-0">
                <label htmlFor={openId} className="text-label-sm text-muted-foreground mb-1 block">
                  {labels.openTimeLabel}
                  <span className="sr-only">{`, ${groupLabel}, ${interpolate(labels.rangeAria, { index: rangeIndex + 1 })}`}</span>
                </label>
                <NativeSelect
                  id={openId}
                  value={range.open}
                  onChange={(e) => onRangeChange(rangeIndex, "open", e.target.value)}
                  aria-invalid={err?.openInvalid || undefined}
                  aria-describedby={err?.openInvalid ? errorId : undefined}
                  disabled={disabled}
                  data-testid={`time-open-${groupId}-${rangeIndex}`}
                  className="h-11 rounded-xl pr-7 pl-2 text-base tabular-nums sm:pr-8 sm:pl-2.5"
                >
                  {openOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              <span
                className="text-muted-foreground hidden pb-3 text-sm sm:inline"
                aria-hidden="true"
              >
                –
              </span>

              <div className="min-w-0">
                <label htmlFor={closeId} className="text-label-sm text-muted-foreground mb-1 block">
                  {labels.closeTimeLabel}
                  <span className="sr-only">{`, ${groupLabel}, ${interpolate(labels.rangeAria, { index: rangeIndex + 1 })}`}</span>
                </label>
                <NativeSelect
                  id={closeId}
                  value={range.close}
                  onChange={(e) => onRangeChange(rangeIndex, "close", e.target.value)}
                  aria-invalid={err?.closeInvalid || undefined}
                  aria-describedby={err?.closeInvalid ? errorId : undefined}
                  disabled={disabled}
                  data-testid={`time-close-${groupId}-${rangeIndex}`}
                  className="h-11 rounded-xl pr-7 pl-2 text-base tabular-nums sm:pr-8 sm:pl-2.5"
                >
                  {closeOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              {canRemove ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => handleRemove(rangeIndex)}
                  disabled={disabled}
                  aria-label={interpolate(labels.removeRangeAria, {
                    index: rangeIndex + 1,
                    day: groupLabel,
                  })}
                  data-testid={`remove-range-${groupId}-${rangeIndex}`}
                  className="text-muted-foreground hover:text-destructive h-11 w-9 shrink-0 rounded-xl sm:w-11"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              ) : (
                // Keeps the selects' width stable when a second range adds a Remove button.
                <span className="w-9 sm:w-11" aria-hidden="true" />
              )}
            </div>

            {err && (
              <p
                id={errorId}
                role="alert"
                data-testid={`range-error-${groupId}-${rangeIndex}`}
                className="text-body-sm text-destructive flex items-start gap-1.5"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{err.messages[0]}</span>
              </p>
            )}
          </div>
        );
      })}

      {dayErrors.length > 0 && (
        <p
          role="alert"
          data-testid={`day-error-${groupId}`}
          className="text-body-sm text-destructive flex items-start gap-1.5"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{dayErrors[0]}</span>
        </p>
      )}

      {ranges.length < MAX_RANGES_PER_DAY && (
        <Button
          ref={addButtonRef}
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onAddRange()}
          disabled={disabled || !canAddRange}
          data-testid={`add-range-${groupId}`}
          className="w-full rounded-xl"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>{labels.addRange}</span>
        </Button>
      )}
    </div>
  );
}
