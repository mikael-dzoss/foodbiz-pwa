"use client";

import { useId, useMemo, useRef, useState, type RefCallback } from "react";
import { ChevronDown, ChevronUp, Clock, MapPin, Truck, X } from "lucide-react";
import type { AddressSuggestion } from "@/domain/address-suggestion";
import { formatMoney } from "@/domain/formatting/money";
import { interpolate, type StorefrontDictionary, type SupportedLocale } from "@/domain/i18n";
import type { OpeningSchedule } from "@/domain/opening-hours";
import {
  collectionPointScheduleFor,
  formatCollectionPointFromFee,
  formatDistance,
  hasValidCoordinates,
  sortCollectionPointsByDistance,
  summarizeCollectionPointFees,
  type GeoPoint,
  type StorefrontCollectionPoint,
} from "@/domain/collection-point";
import { DEFAULT_TIMEZONE } from "@/domain/timezone";
import { Alert, Badge, Button, Field } from "@/components/ui";
import { cn } from "@/lib/utils";
import {
  COLLECTION_POINT_METHOD_VALUE,
  DELIVERY_COLLAPSED_LIMIT,
  formatCollectionPointFee,
  STANDARD_DELIVERY_VALUE,
} from "../delivery-options";
import { AddressAutocomplete } from "./address-autocomplete";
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
  const nearestInputId = `${groupId}-nearest`;
  const methodGroupName = `delivery-method-${groupId}`;
  const pointsGroupName = `collection-point-${groupId}`;

  const nearestInputRef = useRef<HTMLInputElement>(null);
  // Ephemeral proximity state: never stored in checkout draft, order, or localStorage.
  const [nearestQuery, setNearestQuery] = useState("");
  const [origin, setOrigin] = useState<(GeoPoint & { readonly label: string }) | null>(null);
  const [sortAnnouncement, setSortAnnouncement] = useState("");

  const hasStandard = standardDeliveryEnabled;
  const hasPoints = collectionPoints.length > 0;
  const hasGeocodedPoints = useMemo(
    () => collectionPoints.some((point) => hasValidCoordinates(point)),
    [collectionPoints],
  );
  const sortedPoints = useMemo(
    () => sortCollectionPointsByDistance(collectionPoints, origin),
    [collectionPoints, origin],
  );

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
    () => (selectedPointId ? sortedPoints.findIndex((p) => p.id === selectedPointId) : -1),
    [sortedPoints, selectedPointId],
  );

  const [userExpanded, setUserExpanded] = useState<boolean | null>(null);
  const expanded = userExpanded ?? selectedPointIndex >= DELIVERY_COLLAPSED_LIMIT;
  const canCollapse = sortedPoints.length > DELIVERY_COLLAPSED_LIMIT;
  const visiblePoints =
    canCollapse && !expanded ? sortedPoints.slice(0, DELIVERY_COLLAPSED_LIMIT) : sortedPoints;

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

  const handleSelectOriginSuggestion = (suggestion: AddressSuggestion) => {
    const nextOrigin = { lat: suggestion.lat, lng: suggestion.lng, label: suggestion.label };
    setNearestQuery(suggestion.label);
    setOrigin(nextOrigin);
    const nextSorted = sortCollectionPointsByDistance(collectionPoints, nextOrigin);
    const nearest = nextSorted[0];
    const nearestDistance = nearest ? formatDistance(nearest.distanceKm, locale) : null;
    setSortAnnouncement(
      nearest && nearestDistance
        ? interpolate(dict.collectionPointSortedAnnouncement, {
            name: nearest.name,
            distance: nearestDistance,
          })
        : dict.collectionPointSortedNoDistanceAnnouncement,
    );
  };

  const handleClearOrigin = (restoreFocus: boolean) => {
    const hadOrigin = origin !== null;
    setNearestQuery("");
    setOrigin(null);
    if (hadOrigin) {
      setSortAnnouncement(dict.collectionPointOrderRestoredAnnouncement);
    }
    if (restoreFocus) {
      nearestInputRef.current?.focus();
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
                    <span className="text-label-md text-foreground flex min-w-0 items-center gap-1.5">
                      <Truck className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 wrap-anywhere">{dict.deliveryOptionStandard}</span>
                    </span>
                    <Badge
                      variant={standardDeliveryFeeCents <= 0 ? "success" : "outline"}
                      data-testid="delivery-method-fee-standard"
                      className="shrink-0 rounded-md px-2 py-0.5 tabular-nums"
                    >
                      {standardFeeText}
                    </Badge>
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
                    <span className="text-label-md text-foreground flex min-w-0 items-center gap-1.5">
                      <MapPin className="text-primary h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 wrap-anywhere">{dict.collectionPoint}</span>
                    </span>
                    {cpFromFeeText && (
                      <Badge
                        variant={cpStartsFree ? "success" : "outline"}
                        data-testid="delivery-method-fee-collection-point"
                        className="shrink-0 rounded-md px-2 py-0.5 tabular-nums"
                      >
                        {cpFromFeeText}
                      </Badge>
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

      {/* 2. Collection point proximity search & radiogroup (shown when Collection point method is selected) */}
      {selectedMethod === "collection_point" && hasPoints && (
        <>
          {hasGeocodedPoints && (
            <div className="min-w-0" data-testid="collection-point-nearest-search">
              <Field
                id={nearestInputId}
                label={dict.collectionPointFindNearestLabel}
                data-testid="collection-point-nearest-field"
              >
                {(control) => (
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <AddressAutocomplete
                        {...control}
                        ref={nearestInputRef}
                        value={nearestQuery}
                        onValueChange={(nextValue) => {
                          setNearestQuery(nextValue);
                          if (origin !== null && nextValue !== origin.label) {
                            setOrigin(null);
                            setSortAnnouncement(dict.collectionPointOrderRestoredAnnouncement);
                          }
                        }}
                        onSelectSuggestion={handleSelectOriginSuggestion}
                        placeholder={dict.collectionPointFindNearestPlaceholder}
                        labels={{
                          suggestionsLabel: dict.addressSuggestionsLabel,
                          noSuggestions: dict.addressNoSuggestions,
                          countSingular: dict.addressSuggestionsCountSingular,
                          countPlural: dict.addressSuggestionsCountPlural,
                        }}
                        data-testid="collection-point-nearest-input"
                      />
                    </div>
                    {(nearestQuery.length > 0 || origin !== null) && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => handleClearOrigin(true)}
                        data-testid="collection-point-nearest-clear"
                        className="shrink-0 touch-manipulation px-3"
                      >
                        <X className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="sr-only sm:not-sr-only sm:ml-1.5">
                          {dict.collectionPointFindNearestClear}
                        </span>
                      </Button>
                    )}
                  </div>
                )}
              </Field>
            </div>
          )}

          <p
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className="sr-only"
            data-testid="collection-point-sort-status"
          >
            {sortAnnouncement}
          </p>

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
                const distanceText = formatDistance(point.distanceKm, locale);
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
                            <span className="text-label-md text-foreground min-w-0 wrap-anywhere">
                              {point.name}
                            </span>
                            <Badge
                              variant={isFree ? "success" : "outline"}
                              data-testid={`collection-point-fee-${point.id}`}
                              className="shrink-0 rounded-md px-2 py-0.5 tabular-nums"
                            >
                              {feeText}
                            </Badge>
                          </div>
                          {point.description?.trim() && (
                            <p className="text-body-sm text-muted-foreground wrap-anywhere">
                              {point.description.trim()}
                            </p>
                          )}
                          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                            <p className="text-body-sm text-muted-foreground min-w-0 wrap-anywhere">
                              {point.address}, {point.postcode}
                            </p>
                            {distanceText && (
                              <span
                                data-testid={`collection-point-distance-${point.id}`}
                                className="text-label-sm text-muted-foreground shrink-0 tabular-nums"
                              >
                                {distanceText}
                              </span>
                            )}
                          </div>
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
        </>
      )}
    </div>
  );
}
