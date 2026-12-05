"use client";

import { Clock, ExternalLink, Hourglass, MapPin, ShoppingBasket, Truck } from "lucide-react";
import type { ReactNode } from "react";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { formatMoney } from "@/domain/formatting/money";
import { interpolate } from "@/domain/i18n/format";
import type { StorefrontDictionary, SupportedLocale } from "@/domain/i18n/types";
import type { OpeningSchedule } from "@/domain/opening-hours";
import {
  buildDirectionsUrl,
  formatCollectionPointFeeSummary,
  summarizeCollectionPointFees,
  type StorefrontCollectionPoint,
} from "@/domain/collection-point";
import { DEFAULT_TIMEZONE } from "@/domain/timezone";
import { WeeklyHoursDisclosure } from "./weekly-hours-disclosure";

const EMPTY_SCHEDULE: OpeningSchedule = { weekly: null, exceptions: [] };
const EMPTY_LOCATIONS: readonly StorefrontCollectionPoint[] = [];

export interface OrderingDetailsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseRestoreFocus?: () => void;
  mode: "delivery" | "pickup";
  businessName?: string | null;
  minOrderText: string | null;
  pickupAddress?: string | null;
  deliveryFeeCents: number;
  standardDeliveryEnabled?: boolean;
  collectionPoints?: readonly StorefrontCollectionPoint[];
  businessSchedule?: OpeningSchedule;
  timeZone?: string;
  hoursText?: string | null;
  leadTimeText: string;
  locale?: SupportedLocale;
  dict: StorefrontDictionary;
}

function DetailRow({
  icon,
  label,
  testId,
  className,
  children,
}: {
  icon: ReactNode;
  label: string;
  testId?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <li
      data-testid={testId}
      className={`bg-muted/50 flex items-start gap-3 rounded-xl p-3.5 ${className ?? ""}`}
    >
      <span
        className="bg-muted text-primary flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
        aria-hidden="true"
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-label-md text-foreground">{label}</p>
        <div className="text-body-sm text-muted-foreground mt-0.5 tabular-nums">{children}</div>
      </div>
    </li>
  );
}

export function OrderingDetailsDialog({
  open,
  onOpenChange,
  onCloseRestoreFocus,
  mode,
  businessName,
  minOrderText,
  pickupAddress,
  deliveryFeeCents,
  standardDeliveryEnabled = true,
  collectionPoints = EMPTY_LOCATIONS,
  businessSchedule = EMPTY_SCHEDULE,
  timeZone = DEFAULT_TIMEZONE,
  hoursText,
  leadTimeText,
  locale = "en",
  dict,
}: OrderingDetailsDialogProps) {
  const standardFeeDetail =
    deliveryFeeCents > 0
      ? `${dict.detailsDeliveryFee} ${formatMoney(deliveryFeeCents, locale)}`
      : dict.freeDelivery;

  const cpFeeSummary = formatCollectionPointFeeSummary(
    summarizeCollectionPointFees(collectionPoints),
    locale,
    dict.collectionPointFeeFree,
  );

  const directionsUrl = mode === "pickup" ? buildDirectionsUrl(pickupAddress) : null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        closeLabel={dict.dismiss}
        data-testid="ordering-details-dialog"
        onCloseAutoFocus={(event) => {
          if (onCloseRestoreFocus) {
            event.preventDefault();
            onCloseRestoreFocus();
          }
        }}
        className="mx-auto max-w-md space-y-4 rounded-t-2xl px-5 pt-5 sm:max-w-lg md:max-w-2xl"
      >
        <SheetTitle className="pr-10">{dict.orderingDetailsTitle}</SheetTitle>
        <SheetDescription className="sr-only">{dict.orderingDetailsOpen}</SheetDescription>

        <ul className="flex flex-col gap-2.5 sm:grid sm:grid-cols-2">
          {mode === "delivery" && standardDeliveryEnabled && (
            <DetailRow
              icon={<Truck className="h-4 w-4" />}
              label={dict.deliveryOptionStandard}
              testId="ordering-details-standard-delivery"
            >
              <span>{standardFeeDetail}</span>
            </DetailRow>
          )}

          {mode === "delivery" && cpFeeSummary && (
            <DetailRow
              icon={<MapPin className="h-4 w-4" />}
              label={dict.collectionPointDelivery}
              testId="ordering-details-collection-point"
            >
              <span className="wrap-anywhere">
                {cpFeeSummary} · {dict.chosenAtCheckout}
              </span>
            </DetailRow>
          )}

          {mode === "pickup" && pickupAddress && (
            <DetailRow
              icon={<MapPin className="h-4 w-4" />}
              label={dict.detailsPickupAddress}
              testId="ordering-details-pickup-address"
            >
              <p className="wrap-anywhere">{pickupAddress}</p>
              {directionsUrl && (
                <a
                  href={directionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={interpolate(dict.directionsAria, {
                    place: businessName?.trim() || dict.servicePickup,
                  })}
                  data-testid="ordering-details-directions"
                  className="text-primary hover:text-primary/80 focus-visible:ring-ring text-label-sm mt-1.5 inline-flex min-h-9 touch-manipulation items-center gap-1.5 rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-hidden"
                >
                  <span>{dict.directions}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </a>
              )}
            </DetailRow>
          )}

          <DetailRow
            icon={<ShoppingBasket className="h-4 w-4" />}
            label={dict.detailsMinOrder}
            testId="ordering-details-min-order"
          >
            <span>{minOrderText ?? dict.detailsNoMinimum}</span>
          </DetailRow>

          {(hoursText || businessSchedule.weekly) && (
            <DetailRow
              icon={<Clock className="h-4 w-4" />}
              label={dict.detailsHours}
              testId="ordering-details-hours"
              className="sm:col-span-2"
            >
              {hoursText && <p className="wrap-anywhere">{hoursText}</p>}
              {businessSchedule.weekly && (
                <WeeklyHoursDisclosure
                  weekly={businessSchedule.weekly}
                  locale={locale}
                  timeZone={timeZone}
                  expandLabel={dict.seeAllHours}
                  collapseLabel={dict.hideAllHours}
                  closedLabel={dict.storeClosedBadge}
                  todayLabel={dict.today}
                  className={hoursText ? "mt-1" : undefined}
                  data-testid="ordering-details-all-hours"
                />
              )}
            </DetailRow>
          )}

          <DetailRow
            icon={<Hourglass className="h-4 w-4" />}
            label={dict.detailsLeadTime}
            testId="ordering-details-lead-time"
          >
            <span>{leadTimeText}</span>
          </DetailRow>
        </ul>
      </SheetContent>
    </Sheet>
  );
}
