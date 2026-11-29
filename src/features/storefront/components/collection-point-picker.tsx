"use client";

import { useId, useMemo, useState, type RefCallback } from "react";
import { ChevronDown, ChevronUp, Clock, MapPin, Truck } from "lucide-react";
import { formatMoney } from "@/domain/formatting/money";
import { interpolate, type StorefrontDictionary, type SupportedLocale } from "@/domain/i18n";
import type { OpeningSchedule } from "@/domain/opening-hours";
import {
  collectionPointScheduleFor,
  formatCollectionPointFromFee,
  summarizeCollectionPointFees,
  type StorefrontCollectionPoint,
} from "@/domain/collection-point";
import { DEFAULT_TIMEZONE } from "@/domain/timezone";
import { Alert, Button } from "@/components/ui";
import { cn } from "@/lib/utils";
import {
  COLLECTION_POINT_METHOD_VALUE,
  DELIVERY_COLLAPSED_LIMIT,
  formatCollectionPointFee,
  STANDARD_DELIVERY_VALUE,
} from "../delivery-options";
import { WeeklyHoursDisclosure } from "./weekly-hours-disclosure";

export interface CollectionPointPickerProps {
  standardDeliveryEnabled: boolean;
  collectionPoints: readonly StorefrontCollectionPoint[];
  /** Standard delivery fee in cents, shown on the standard delivery option. */
  standardDeliveryFeeCents?: number;
  businessSchedule: OpeningSchedule;
  timeZone?: string;
  now?: Date;
  selectedMethod: "standard" | "collection_point" | null;
  selectedChoice: string | null;
  onSelect: (choice: string) => void;
  locale: SupportedLocale;
  dict: StorefrontDictionary;
  /** Show a prompt when multiple options exist and none is picked yet. */
  showRequiredPrompt?: boolean;
  /** Inline server/validation error rendered inside the picker (`role="alert"`). */
  error?: string | null;
  /** Optional ref callback to focus or scroll the picker container on error. */
  pickerRef?: RefCallback<HTMLElement>;
  "data-testid"?: string;
}

function RadioDot({ selected }: { selected: boolean }) {
  return (
    <span className="pt-0.5" aria-hidden="true">
      <span
        className={cn(
          "flex h-4 w-4 items-center justify-center rounded-full border-2",
          selected ? "border-primary bg-card" : "border-input",
        )}
      >
        {selected && <span className="bg-primary h-2 w-2 rounded-full" />}
      </span>
    </span>
  );
}

/**
 * Checkout delivery-method & collection-point picker (Stitch C-11 v3, #417):
 * 1. "Delivery method" radiogroup: Standard delivery (fee) vs Collection point (fee summary).
 *    Only offered methods appear; a single offered method is preselected.
 * 2. When Collection point is chosen, a second radiogroup of active points with name, address,
 *    fee pill ("Free" or amount), and a collapsed 7-day "See opening hours" disclosure.
 */
export function CollectionPointPicker({
  standardDeliveryEnabled,
  collectionPoints,
  standardDeliveryFeeCents = 0,
  businessSchedule,
  timeZone = DEFAULT_TIMEZONE,
  now,
  selectedMethod,
  selectedChoice,
  onSelect,
  locale,
  dict,
  showRequiredPrompt = false,
  error = null,
  pickerRef,
  "data-testid": testId = "collection-point-picker",
}: CollectionPointPickerProps) {
  const groupId = useId();
  const errorId = `${groupId}-error`;
  const methodGroupName = `delivery-method-${groupId}`;
  const pointsGroupName = `collection-point-${groupId}`;

  const hasStandard = standardDeliveryEnabled;
  const hasPoints = collectionPoints.length > 0;

  const feeSummary = useMemo(
    () => summarizeCollectionPointFees(collectionPoints),
    [collectionPoints],
  );
  const cpFromFeeText = useMemo(
    () =>
      formatCollectionPointFromFee(
        feeSummary,
        locale,
        dict.collectionPointFeeFree,
        dict.collectionPointFeeFrom,
      ),
    [feeSummary, locale, dict.collectionPointFeeFree, dict.collectionPointFeeFrom],
  );
  const cpStartsFree =
    feeSummary.kind === "free" || (feeSummary.kind === "range" && feeSummary.minCents <= 0);

  const selectedPointId =
    selectedChoice &&
    selectedChoice !== STANDARD_DELIVERY_VALUE &&
    selectedChoice !== COLLECTION_POINT_METHOD_VALUE
      ? selectedChoice
      : null;

  const selectedPointIndex = useMemo(
    () => (selectedPointId ? collectionPoints.findIndex((p) => p.id === selectedPointId) : -1),
    [collectionPoints, selectedPointId],
  );

  const [userExpanded, setUserExpanded] = useState<boolean | null>(null);
  const expanded = userExpanded ?? selectedPointIndex >= DELIVERY_COLLAPSED_LIMIT;
  const canCollapse = collectionPoints.length > DELIVERY_COLLAPSED_LIMIT;
  const visiblePoints =
    canCollapse && !expanded
      ? collectionPoints.slice(0, DELIVERY_COLLAPSED_LIMIT)
      : collectionPoints;

  if (!hasStandard && !hasPoints) {
    return (
      <Alert
        ref={pickerRef}
        tabIndex={-1}
        tone="error"
        role={error ? "alert" : "status"}
        data-testid={`${testId}-unavailable`}
      >
        <span data-testid={error ? `${testId}-error` : undefined}>
          {error ?? dict.orderErrorServiceDisabled}
        </span>
      </Alert>
    );
  }

  const handleSelectCollectionPointMethod = () => {
    if (selectedPointId && collectionPoints.some((p) => p.id === selectedPointId)) {
      return;
    }
    if (collectionPoints.length === 1) {
      onSelect(collectionPoints[0].id);
    } else {
      onSelect(COLLECTION_POINT_METHOD_VALUE);
    }
  };

  const standardFeeText =
    standardDeliveryFeeCents > 0
      ? formatMoney(standardDeliveryFeeCents, locale)
      : dict.collectionPointFeeFree;

  return (
    <div
      ref={pickerRef}
      tabIndex={-1}
      aria-describedby={error ? errorId : undefined}
      data-testid={testId}
      className="focus-visible:ring-ring min-w-0 space-y-4 rounded-xl focus:outline-hidden focus-visible:ring-2"
    >
      {/* 1. Delivery method radiogroup */}
      <fieldset
        role="radiogroup"
        aria-describedby={error ? errorId : undefined}
        data-testid={`${testId}-method-group`}
        className="min-w-0 space-y-2"
      >
        <legend className="text-label-sm text-muted-foreground tracking-wider uppercase">
          {dict.deliveryMethodTitle}
          {showRequiredPrompt && hasStandard && hasPoints && (
            <span className="text-destructive ml-1" aria-hidden="true">
              *
            </span>
          )}
        </legend>

        {error && (
          <Alert tone="error" id={errorId} data-testid={`${testId}-error`}>
            {error}
          </Alert>
        )}

        <div className="space-y-2">
          {hasStandard && (
            <div className="relative">
              <input
                id={`${groupId}-method-standard`}
                type="radio"
                name={methodGroupName}
                value={STANDARD_DELIVERY_VALUE}
                checked={selectedMethod === "standard"}
                onChange={() => onSelect(STANDARD_DELIVERY_VALUE)}
                aria-describedby={error ? errorId : undefined}
                className="peer sr-only"
                data-testid="delivery-method-radio-standard"
              />
              <label
                htmlFor={`${groupId}-method-standard`}
                data-testid="delivery-method-option-standard"
                className={cn(
                  "flex min-h-11 cursor-pointer touch-manipulation items-start gap-3 rounded-xl border p-3 transition-colors duration-150 motion-reduce:transition-none",
                  "active:bg-muted/60",
                  "peer-focus-visible:ring-ring peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2",
                  selectedMethod === "standard"
                    ? "border-primary bg-primary/5 ring-primary ring-1"
                    : "border-border bg-card hover:border-input",
                )}
              >
                <RadioDot selected={selectedMethod === "standard"} />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-label-strong text-foreground flex min-w-0 items-center gap-1.5">
                      <Truck className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 wrap-anywhere">{dict.deliveryOptionStandard}</span>
                    </span>
                    <span
                      data-testid="delivery-method-fee-standard"
                      className={cn(
                        "shrink-0 rounded-md px-2 py-0.5 tabular-nums",
                        standardDeliveryFeeCents <= 0
                          ? "text-label-sm bg-primary-soft text-primary-soft-foreground"
                          : "text-label-strong bg-muted text-foreground",
                      )}
                    >
                      {standardFeeText}
                    </span>
                  </div>
                  <p className="text-body-sm text-muted-foreground wrap-anywhere">
                    {dict.deliveryOptionStandardHint}
                  </p>
                </div>
              </label>
            </div>
          )}

          {hasPoints && (
            <div className="relative">
              <input
                id={`${groupId}-method-collection-point`}
                type="radio"
                name={methodGroupName}
                value={COLLECTION_POINT_METHOD_VALUE}
                checked={selectedMethod === "collection_point"}
                onChange={handleSelectCollectionPointMethod}
                aria-describedby={error ? errorId : undefined}
                className="peer sr-only"
                data-testid="delivery-method-radio-collection-point"
              />
              <label
                htmlFor={`${groupId}-method-collection-point`}
                data-testid="delivery-method-option-collection-point"
                className={cn(
                  "flex min-h-11 cursor-pointer touch-manipulation items-start gap-3 rounded-xl border p-3 transition-colors duration-150 motion-reduce:transition-none",
                  "active:bg-muted/60",
                  "peer-focus-visible:ring-ring peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2",
                  selectedMethod === "collection_point"
                    ? "border-primary bg-primary/5 ring-primary ring-1"
                    : "border-border bg-card hover:border-input",
                )}
              >
                <RadioDot selected={selectedMethod === "collection_point"} />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-label-strong text-foreground flex min-w-0 items-center gap-1.5">
                      <MapPin className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 wrap-anywhere">{dict.collectionPoint}</span>
                    </span>
                    {cpFromFeeText && (
                      <span
                        data-testid="delivery-method-fee-collection-point"
                        className={cn(
                          "shrink-0 rounded-md px-2 py-0.5 tabular-nums",
                          cpStartsFree
                            ? "text-label-sm bg-primary-soft text-primary-soft-foreground"
                            : "text-label-strong bg-muted text-foreground",
                        )}
                      >
                        {cpFromFeeText}
                      </span>
                    )}
                  </div>
                  <p className="text-body-sm text-muted-foreground wrap-anywhere">
                    {dict.deliveryOptionCollectionPointHint}
                  </p>
                </div>
              </label>
            </div>
          )}
        </div>
      </fieldset>

      {/* 2. Collection point radiogroup (shown when Collection point method is selected) */}
      {selectedMethod === "collection_point" && hasPoints && (
        <fieldset
          role="radiogroup"
          aria-describedby={error ? errorId : undefined}
          data-testid={`${testId}-points-group`}
          className="min-w-0 space-y-2"
        >
          <legend className="text-label-sm text-muted-foreground tracking-wider uppercase">
            {dict.collectionPointChooseTile}
            {showRequiredPrompt && collectionPoints.length > 1 && (
              <span className="text-destructive ml-1" aria-hidden="true">
                *
              </span>
            )}
          </legend>

          {showRequiredPrompt && !selectedPointId && !error && (
            <p
              data-testid="collection-point-choose-prompt"
              className="text-body-sm text-muted-foreground"
            >
              {dict.collectionPointChoosePrompt}
            </p>
          )}

          <div className="space-y-2">
            {visiblePoints.map((point) => {
              const isSelected = selectedPointId === point.id;
              const inputId = `${groupId}-point-${point.id}`;
              const feeText = formatCollectionPointFee(
                point.feeCents,
                locale,
                dict.collectionPointFeeFree,
              );
              const isFree = point.feeCents <= 0;
              const effectiveWeekly = collectionPointScheduleFor(
                businessSchedule,
                point.weeklyHours,
              ).weekly;

              return (
                <div
                  key={point.id}
                  data-testid={`collection-point-option-${point.id}`}
                  className={cn(
                    "min-w-0 rounded-xl border transition-colors duration-150 motion-reduce:transition-none",
                    isSelected
                      ? "border-primary bg-primary/5 ring-primary ring-1"
                      : "border-border bg-card hover:border-input",
                  )}
                >
                  <div className="relative">
                    <input
                      id={inputId}
                      type="radio"
                      name={pointsGroupName}
                      value={point.id}
                      checked={isSelected}
                      onChange={() => onSelect(point.id)}
                      aria-describedby={error ? errorId : undefined}
                      className="peer sr-only"
                      data-testid={`collection-point-radio-${point.id}`}
                    />
                    <label
                      htmlFor={inputId}
                      className="peer-focus-visible:ring-ring flex min-h-11 cursor-pointer touch-manipulation items-start gap-3 rounded-xl p-3 peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2"
                    >
                      <RadioDot selected={isSelected} />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-label-strong text-foreground min-w-0 wrap-anywhere">
                            {point.name}
                          </span>
                          <span
                            data-testid={`collection-point-fee-${point.id}`}
                            className={cn(
                              "shrink-0 rounded-md px-2 py-0.5 tabular-nums",
                              isFree
                                ? "text-label-sm bg-primary-soft text-primary-soft-foreground"
                                : "text-label-strong bg-muted text-foreground",
                            )}
                          >
                            {feeText}
                          </span>
                        </div>
                        {point.description?.trim() && (
                          <p className="text-body-sm text-muted-foreground wrap-anywhere">
                            {point.description.trim()}
                          </p>
                        )}
                        <p className="text-body-sm text-muted-foreground wrap-anywhere">
                          {point.address}, {point.postcode}
                        </p>
                      </div>
                    </label>
                  </div>

                  {/* Sibling disclosure (never nested inside <label>) */}
                  <div className="px-3 pb-2.5 pl-10">
                    {effectiveWeekly ? (
                      <WeeklyHoursDisclosure
                        weekly={effectiveWeekly}
                        locale={locale}
                        timeZone={timeZone}
                        now={now}
                        expandLabel={dict.seeOpeningHours}
                        collapseLabel={dict.hideAllHours}
                        closedLabel={dict.storeClosedBadge}
                        todayLabel={dict.today}
                        showLeadingClock
                        data-testid={`collection-point-hours-${point.id}`}
                      />
                    ) : (
                      <p
                        data-testid={`collection-point-hours-${point.id}`}
                        className="text-caption text-muted-foreground flex items-center gap-1.5 py-1"
                      >
                        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{dict.collectionPointSameAsShopHours}</span>
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {canCollapse && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-expanded={expanded}
              onClick={() => setUserExpanded(!expanded)}
              data-testid="collection-points-toggle"
              className="text-label-sm min-h-9 w-full touch-manipulation rounded-lg"
            >
              {expanded ? (
                <>
                  <span>{dict.collectionPointShowFewer}</span>
                  <ChevronUp className="ml-1.5 h-4 w-4" aria-hidden="true" />
                </>
              ) : (
                <>
                  <span>
                    {interpolate(dict.collectionPointShowAll, {
                      count: String(collectionPoints.length),
                    })}
                  </span>
                  <ChevronDown className="ml-1.5 h-4 w-4" aria-hidden="true" />
                </>
              )}
            </Button>
          )}
        </fieldset>
      )}
    </div>
  );
}
