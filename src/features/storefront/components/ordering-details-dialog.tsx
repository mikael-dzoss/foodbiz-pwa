"use client";

import { Clock, Hourglass, MapPin, ShoppingBasket, Truck } from "lucide-react";
import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import type { StorefrontDictionary, SupportedLocale } from "@/domain/i18n";
import type { OpeningSchedule } from "@/domain/opening-hours";
import type { StorefrontCollectionPoint } from "@/domain/collection-point";
import { CollectionPointPicker } from "./collection-point-picker";

const EMPTY_SCHEDULE: OpeningSchedule = { weekly: null, exceptions: [] };
const EMPTY_LOCATIONS: readonly StorefrontCollectionPoint[] = [];
const NOOP = () => {};

export interface OrderingDetailsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "delivery" | "pickup";
  deliveryFeeText: string;
  minOrderText: string | null;
  pickupAddress?: string | null;
  deliveryFeeCents?: number;
  standardDeliveryEnabled?: boolean;
  collectionPoints?: readonly StorefrontCollectionPoint[];
  businessSchedule?: OpeningSchedule;
  selectedDeliveryChoice?: string | null;
  onSelectCollectionPoint?: (choice: string) => void;
  hoursText?: string | null;
  statusText: string;
  isOpenNow: boolean;
  leadTimeText: string;
  locale?: SupportedLocale;
  dict: StorefrontDictionary;
}

function DetailRow({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3">
      <span
        className="border-border bg-muted text-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border"
        aria-hidden="true"
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-muted-foreground text-xs">{label}</p>
        <div className="text-foreground text-sm font-medium tabular-nums">{children}</div>
      </div>
    </li>
  );
}

export function OrderingDetailsDialog({
  open,
  onOpenChange,
  mode,
  deliveryFeeText,
  minOrderText,
  pickupAddress,
  deliveryFeeCents = 0,
  standardDeliveryEnabled = true,
  collectionPoints = EMPTY_LOCATIONS,
  businessSchedule = EMPTY_SCHEDULE,
  selectedDeliveryChoice = null,
  onSelectCollectionPoint = NOOP,
  hoursText,
  statusText,
  isOpenNow,
  leadTimeText,
  locale = "en",
  dict,
}: OrderingDetailsDialogProps) {
  const collectionPointSelected =
    mode === "delivery" && selectedDeliveryChoice !== null && selectedDeliveryChoice !== "standard";
  // Collection points show their hours only; no open/closed chip (owner decision, #415).
  const showStatusBadge = !collectionPointSelected && !(mode === "pickup" && !isOpenNow);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={dict.dismiss}
        data-testid="ordering-details-dialog"
        className="animate-pop-in w-screen-gutter max-h-dvh max-w-sm gap-4 overflow-y-auto overscroll-none rounded-2xl p-5"
      >
        <DialogTitle className="pr-10">{dict.orderingDetailsTitle}</DialogTitle>
        <DialogDescription className="sr-only">{dict.orderingDetailsOpen}</DialogDescription>

        {mode === "delivery" && collectionPoints.length > 0 && (
          <CollectionPointPicker
            standardDeliveryEnabled={standardDeliveryEnabled}
            collectionPoints={collectionPoints}
            standardDeliveryFeeCents={deliveryFeeCents}
            businessSchedule={businessSchedule}
            selectedChoice={selectedDeliveryChoice}
            onSelect={onSelectCollectionPoint}
            locale={locale}
            dict={dict}
            label={dict.collectionPointSectionTitle}
            data-testid="ordering-details-pickup-picker"
          />
        )}

        <ul className="flex flex-col gap-3">
          {mode === "pickup" && pickupAddress && (
            <DetailRow icon={<MapPin className="h-4 w-4" />} label={dict.detailsPickupAddress}>
              <span className="wrap-anywhere">{pickupAddress}</span>
            </DetailRow>
          )}
          {mode === "delivery" && (
            <>
              <DetailRow icon={<Truck className="h-4 w-4" />} label={dict.detailsDeliveryFee}>
                {deliveryFeeText}
              </DetailRow>
              <DetailRow icon={<ShoppingBasket className="h-4 w-4" />} label={dict.detailsMinOrder}>
                {minOrderText ?? dict.detailsNoMinimum}
              </DetailRow>
            </>
          )}
          {(hoursText || showStatusBadge) && (
            <DetailRow icon={<Clock className="h-4 w-4" />} label={dict.detailsHours}>
              <span className="flex flex-wrap items-center gap-2">
                {hoursText && <span>{hoursText}</span>}
                {showStatusBadge && (
                  <span
                    data-testid="ordering-details-status"
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
                      isOpenNow ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${isOpenNow ? "bg-primary" : "bg-secondary"}`}
                      aria-hidden="true"
                    />
                    {statusText}
                  </span>
                )}
              </span>
            </DetailRow>
          )}
          <DetailRow icon={<Hourglass className="h-4 w-4" />} label={dict.detailsLeadTime}>
            {leadTimeText}
          </DetailRow>
        </ul>
      </DialogContent>
    </Dialog>
  );
}
