"use client";

import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Clock, Info } from "lucide-react";
import { formatMoney } from "@/domain/formatting/money";
import type { BusinessSettings } from "@/domain/business";
import { formatLeadTime, getLeadTime } from "@/domain/lead-time";
import { interpolate } from "@/domain/i18n/format";
import type { StorefrontDictionary, SupportedLocale } from "@/domain/i18n/types";
import { formatRange, rangesForDate, type OpeningSchedule } from "@/domain/opening-hours";
import {
  applyCollectionPointFeeOverride,
  filterOfferedCollectionPoints,
  formatCollectionPointFeeSummary,
  summarizeCollectionPointFees,
  type StorefrontCollectionPoint,
} from "@/domain/collection-point";
import { DEFAULT_TIMEZONE } from "@/domain/timezone";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useToastOptional } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import {
  useCartOptional,
  resolveServiceMode,
  type StorefrontServiceMode,
} from "../context/cart-context";
import { useOpenNowStatus } from "../use-is-open-now";
import { OrderingDetailsDialog } from "./ordering-details-dialog";
import { Button } from "@/components/ui/button";

const EMPTY_COLLECTION_POINTS: readonly StorefrontCollectionPoint[] = [];

export interface ServiceToggleHeaderProps {
  isAcceptingOrders: boolean;
  isOpen: boolean;
  orderTimingScheduled?: boolean;
  openingHoursText?: string | null;
  businessName?: string | null;
  businessAddress?: string | null;
  standardDeliveryEnabled?: boolean;
  collectionPoints?: readonly StorefrontCollectionPoint[];
  settings?:
    | (Pick<
        BusinessSettings,
        "serviceTypes" | "deliveryFee" | "minOrderAmount" | "orderTimingScheduled"
      > &
        Partial<
          Pick<
            BusinessSettings,
            | "leadTimeValue"
            | "leadTimeUnit"
            | "weeklyHours"
            | "hoursExceptions"
            | "timezone"
            | "collectionPointFeeOverrideEnabled"
            | "collectionPointFeeOverrideCents"
          >
        >)
    | null;
  locale: SupportedLocale;
  dict: StorefrontDictionary;
}

export function ServiceToggleHeader({
  isAcceptingOrders,
  isOpen,
  orderTimingScheduled = true,
  openingHoursText,
  businessName,
  businessAddress,
  standardDeliveryEnabled,
  collectionPoints = EMPTY_COLLECTION_POINTS,
  settings,
  locale,
  dict,
}: ServiceToggleHeaderProps) {
  const cart = useCartOptional();
  const toast = useToastOptional();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const lastTriggerRef = useRef<HTMLButtonElement | null>(null);
  const serviceCardRef = useRef<HTMLDivElement | null>(null);
  const prevDetailsOpenRef = useRef(false);

  const resolvedStandardDeliveryEnabled =
    standardDeliveryEnabled ?? settings?.serviceTypes?.standardDelivery ?? true;
  const offeredCollectionPoints = useMemo(
    () =>
      applyCollectionPointFeeOverride(
        filterOfferedCollectionPoints(settings?.serviceTypes?.collectionPoint, collectionPoints),
        settings,
      ),
    [
      settings?.serviceTypes?.collectionPoint,
      settings?.collectionPointFeeOverrideEnabled,
      settings?.collectionPointFeeOverrideCents,
      collectionPoints,
    ],
  );
  // Delivery is offered as standard delivery and/or as collection points (active points only).
  const deliveryEnabled = resolvedStandardDeliveryEnabled || offeredCollectionPoints.length > 0;
  const pickupEnabled = settings?.serviceTypes?.pickup ?? true;

  const storedMode = cart?.serviceMode ?? "delivery";
  const activeMode = resolveServiceMode(storedMode, {
    delivery: deliveryEnabled,
    pickup: pickupEnabled,
  });

  const deliveryFee = settings?.deliveryFee ?? 0;
  const minOrderAmount = settings?.minOrderAmount ?? 0;
  const timeZone = settings?.timezone ?? DEFAULT_TIMEZONE;
  const businessSchedule = useMemo<OpeningSchedule>(
    () => ({ weekly: settings?.weeklyHours ?? null, exceptions: settings?.hoursExceptions ?? [] }),
    [settings?.weeklyHours, settings?.hoursExceptions],
  );
  // Structured hours (#372) are evaluated on the client clock; `isOpen` (cached) is the fallback
  // for free-text hours and the neutral state before hydration.
  const hasStructuredHours =
    businessSchedule.weekly !== null || businessSchedule.exceptions.length > 0;
  const openNow = useOpenNowStatus(businessSchedule, timeZone);
  const structuredStatus = hasStructuredHours ? openNow : null;
  // Structured hours but no client clock yet (SSR / first paint): neutral, never the cached flag.
  const statusPending = hasStructuredHours && openNow === null;
  const isStoreOpen = isAcceptingOrders && (structuredStatus ? structuredStatus.isOpen : isOpen);
  const legacyHoursText = hasStructuredHours ? null : openingHoursText;
  // Compact structured hours for today (e.g. "11:00–14:00 · 18:00–22:00"); during an active
  // overnight spill from yesterday, show that overnight range first.
  const todayRangesText = structuredStatus
    ? [
        ...(structuredStatus.activeSpill ? [structuredStatus.activeSpill] : []),
        ...(rangesForDate(businessSchedule, structuredStatus.today)?.ranges ?? []),
      ]
        .map(formatRange)
        .join(" · ")
    : "";
  const leadTimeText = formatLeadTime(getLeadTime(settings), locale);
  const deliveryFeeText =
    deliveryFee > 0
      ? dict.deliveryFeeShort.replace("{amount}", formatMoney(deliveryFee, locale))
      : dict.freeDelivery;
  const minOrderText =
    minOrderAmount > 0
      ? dict.minOrderShort.replace("{amount}", formatMoney(minOrderAmount, locale))
      : null;
  const collectionPointFeeSummaryText = formatCollectionPointFeeSummary(
    summarizeCollectionPointFees(offeredCollectionPoints),
    locale,
    dict.collectionPointFeeFree,
  );
  const collectionPointSubline = [dict.collectionPoint, minOrderText].filter(Boolean).join(" · ");

  // Defaults only apply to the legacy free-text branch; structured hours never invent times.
  let openTime = hasStructuredHours ? "" : "07:30";
  let closeTime = hasStructuredHours ? "" : "19:30";
  if (structuredStatus) {
    if (structuredStatus.closesAt) closeTime = structuredStatus.closesAt;
  } else if (!hasStructuredHours && openingHoursText) {
    const timeMatch = openingHoursText.match(/(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/);
    if (timeMatch) {
      openTime = timeMatch[1];
      closeTime = timeMatch[2];
    }
  }

  let opensText = openTime ? `${dict.opensAt} ${openTime}` : "";
  if (structuredStatus?.next) {
    const { date, time } = structuredStatus.next;
    opensText =
      date === structuredStatus.today
        ? `${dict.opensAt} ${time}`
        : interpolate(dict.opensOnDayAt, {
            day: new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(
              new Date(`${date}T12:00:00Z`),
            ),
            time,
          });
  } else if (structuredStatus) {
    opensText = "";
  }
  const closesText = closeTime ? `${dict.closesAt} ${closeTime}` : "";

  // A paused shop takes no orders, so there is nothing to choose: the tiles are plain text.
  const detailsInteractive = isAcceptingOrders;
  // Pausing closes an open dialog for good, so it cannot pop back up when ordering resumes.
  if (!detailsInteractive && detailsOpen) setDetailsOpen(false);
  const openDetails = (event: MouseEvent<HTMLButtonElement>) => {
    lastTriggerRef.current = event.currentTarget;
    setDetailsOpen(true);
  };
  const restoreTriggerFocus = () => {
    if (lastTriggerRef.current?.isConnected) {
      lastTriggerRef.current.focus({ preventScroll: true });
      return;
    }
    serviceCardRef.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (prevDetailsOpenRef.current && !detailsOpen && !detailsInteractive) {
      serviceCardRef.current?.focus({ preventScroll: true });
    }
    prevDetailsOpenRef.current = detailsOpen;
  }, [detailsOpen, detailsInteractive]);
  const infoGlyph = detailsInteractive ? <InfoGlyph label={dict.orderingDetailsOpen} /> : null;

  const handleSelectMode = (targetMode: StorefrontServiceMode) => {
    const isTargetEnabled = targetMode === "delivery" ? deliveryEnabled : pickupEnabled;
    if (!isTargetEnabled) {
      toast?.showToast(
        targetMode === "pickup" ? dict.pickupUnavailableToast : dict.deliveryUnavailableToast,
      );
      return;
    }
    cart?.setServiceMode(targetMode);
  };

  return (
    <section data-testid="service-toggle-header" className="mb-4 flex flex-col gap-3">
      {/* Row 1: Segmented Delivery | Pickup toggle + Readiness badge */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* 32px segments are an owner-approved exception (#227): they match the readiness badge. */}
        <SegmentedControl
          aria-label={dict.fulfillmentMode}
          data-testid="service-mode-toggle"
          value={activeMode}
          onValueChange={handleSelectMode}
          className="border-border bg-muted inline-flex items-center gap-0 rounded-full border p-0.5"
          optionClassName="min-h-8 min-w-11 flex-none rounded-full px-3 py-1 text-xs font-semibold duration-150"
          selectedClassName="bg-primary text-primary-foreground"
          options={[
            {
              value: "delivery",
              label: dict.deliveryToggleLabel,
              unavailable: !deliveryEnabled,
              "data-testid": "service-mode-delivery",
            },
            {
              value: "pickup",
              label: dict.pickupToggleLabel,
              unavailable: !pickupEnabled,
              "data-testid": "service-mode-pickup",
            },
          ]}
        />

        <DetailsTrigger
          interactive={detailsInteractive}
          onOpen={openDetails}
          data-testid="readiness-badge"
          className="border-border bg-card text-muted-foreground inline-flex min-h-9.5 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium"
          interactiveClassName="hover:text-foreground focus-visible:ring-ring transition-colors focus-visible:ring-2 focus-visible:outline-hidden motion-reduce:transition-none"
        >
          <Clock className="text-primary h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="tabular-nums">
            {dict.orderReadyTime.replace("{leadTime}", leadTimeText)}
          </span>
          {detailsInteractive && (
            <span className="sr-only">{` – ${dict.orderingDetailsOpen}`}</span>
          )}
        </DetailsTrigger>
      </div>

      {/* Row 2: Bordered 2-tile card (Service fee/address | Store status) */}
      <div
        ref={serviceCardRef}
        tabIndex={-1}
        role={!isAcceptingOrders ? "alert" : "status"}
        aria-live="polite"
        data-testid="service-status-card"
        className="border-border bg-card divide-border focus-visible:ring-ring grid grid-cols-2 divide-x rounded-xl border p-1.5 focus:outline-hidden focus-visible:ring-2"
      >
        {/* Left tile */}
        <DetailsTrigger
          interactive={detailsInteractive}
          onOpen={openDetails}
          data-testid="service-info-tile"
          className={TILE_CLASS}
          interactiveClassName={TILE_INTERACTIVE_CLASS}
        >
          {activeMode === "pickup" ? (
            <>
              <span className="text-foreground text-label-strong inline-flex items-center gap-1 font-semibold">
                {dict.noFees}
                {infoGlyph}
              </span>
              {businessAddress && (
                <span className="text-muted-foreground mt-0.5 line-clamp-1 text-xs">
                  {businessAddress}
                </span>
              )}
            </>
          ) : !deliveryEnabled ? (
            <span className="text-muted-foreground text-label-strong inline-flex items-center gap-1">
              {dict.orderErrorServiceDisabled}
              {infoGlyph}
            </span>
          ) : resolvedStandardDeliveryEnabled ? (
            <>
              <span className="text-foreground text-label-strong inline-flex items-center gap-1 font-semibold tabular-nums">
                {deliveryFeeText}
                {infoGlyph}
              </span>
              {minOrderText && (
                <span className="text-muted-foreground mt-0.5 text-xs tabular-nums">
                  {minOrderText}
                </span>
              )}
            </>
          ) : (
            <>
              <span className="text-foreground text-label-strong inline-flex items-center gap-1 font-semibold tabular-nums">
                {collectionPointFeeSummaryText}
                {infoGlyph}
              </span>
              <span className="text-muted-foreground text-caption mt-0.5 line-clamp-1 tabular-nums">
                {collectionPointSubline}
              </span>
            </>
          )}
        </DetailsTrigger>

        {/* Right tile */}
        <DetailsTrigger
          interactive={detailsInteractive}
          onOpen={openDetails}
          data-testid="store-status-tile"
          className={TILE_CLASS}
          interactiveClassName={TILE_INTERACTIVE_CLASS}
        >
          {!isAcceptingOrders ? (
            <>
              <span className="flex items-center gap-1.5">
                <span className="bg-destructive h-2 w-2 shrink-0 rounded-full" aria-hidden="true" />
                <span className="text-foreground text-label-strong font-semibold">
                  {dict.notAcceptingOrdersShort}
                </span>
                {infoGlyph}
              </span>
              <span className="text-muted-foreground mt-0.5 text-xs">
                {dict.notAcceptingOrdersBanner}
              </span>
              {legacyHoursText && <span className="sr-only">{legacyHoursText}</span>}
            </>
          ) : statusPending ? (
            <span className="flex items-center gap-1.5" data-testid="store-status-pending">
              <span
                className="bg-muted-foreground/40 h-2 w-2 shrink-0 rounded-full"
                aria-hidden="true"
              />
              {infoGlyph}
            </span>
          ) : isStoreOpen ? (
            <>
              <span className="flex items-center gap-1.5">
                <span className="bg-primary h-2 w-2 shrink-0 rounded-full" aria-hidden="true" />
                <span className="text-foreground text-label-strong font-semibold">
                  {dict.storeOpenBadge}
                </span>
                {infoGlyph}
              </span>
              {closesText && (
                <span className="text-muted-foreground mt-0.5 text-xs tabular-nums">
                  {closesText}
                </span>
              )}
              {legacyHoursText && <span className="sr-only">{legacyHoursText}</span>}
            </>
          ) : (
            <>
              <span className="flex items-center gap-1.5">
                <span className="bg-secondary h-2 w-2 shrink-0 rounded-full" aria-hidden="true" />
                <span className="text-foreground text-label-strong font-semibold">
                  {dict.storeClosedBadge}
                </span>
                {infoGlyph}
              </span>
              {opensText && (
                <span className="text-muted-foreground mt-0.5 text-xs tabular-nums">
                  {opensText}
                </span>
              )}
              {orderTimingScheduled && (
                <span className="text-muted-foreground text-caption mt-0.5 leading-snug">
                  {dict.storeClosedBanner}
                </span>
              )}
              <span className="sr-only">{dict.scheduledOnlyNotice}</span>
            </>
          )}
        </DetailsTrigger>
      </div>

      <OrderingDetailsDialog
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
        onCloseRestoreFocus={restoreTriggerFocus}
        mode={activeMode}
        businessName={businessName}
        minOrderText={minOrderAmount > 0 ? formatMoney(minOrderAmount, locale) : null}
        pickupAddress={businessAddress}
        standardDeliveryEnabled={resolvedStandardDeliveryEnabled}
        collectionPoints={offeredCollectionPoints}
        businessSchedule={businessSchedule}
        timeZone={timeZone}
        deliveryFeeCents={deliveryFee}
        hoursText={
          legacyHoursText ?? (structuredStatus ? todayRangesText || dict.storeClosedBadge : null)
        }
        leadTimeText={leadTimeText}
        locale={locale}
        dict={dict}
      />
    </section>
  );
}

const TILE_CLASS =
  "flex min-h-14 flex-col items-center justify-center rounded-lg px-2 py-1 text-center";
const TILE_INTERACTIVE_CLASS =
  "group hover:bg-muted/50 focus-visible:ring-ring transition-colors focus-visible:ring-2 focus-visible:outline-hidden motion-reduce:transition-none";

/** Opens the ordering details dialog, or renders plain content when there is nothing to open. */
function DetailsTrigger({
  interactive,
  onOpen,
  className,
  interactiveClassName,
  children,
  "data-testid": testId,
}: {
  interactive: boolean;
  onOpen: (event: MouseEvent<HTMLButtonElement>) => void;
  className: string;
  interactiveClassName: string;
  children: ReactNode;
  "data-testid": string;
}) {
  if (!interactive) {
    return (
      <div data-testid={testId} className={className}>
        {children}
      </div>
    );
  }
  return (
    <Button
      variant="unstyled"
      size="none"
      type="button"
      aria-haspopup="dialog"
      onClick={onOpen}
      data-testid={testId}
      className={cn(className, interactiveClassName)}
    >
      {children}
    </Button>
  );
}

function InfoGlyph({ label }: { label: string }) {
  return (
    <Info
      className="text-muted-foreground group-hover:text-foreground h-3.5 w-3.5 shrink-0"
      aria-label={label}
      role="img"
    />
  );
}
