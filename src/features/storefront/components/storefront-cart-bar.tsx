"use client";

import Link from "next/link";
import { ShoppingCart, ArrowRight, CheckCircle2 } from "lucide-react";
import { formatMoney } from "@/domain/formatting/money";
import type { SupportedLocale, StorefrontDictionary } from "@/domain/i18n";
import { useCart } from "../context/cart-context";

const PROGRESS_WIDTH_CLASSES = [
  "w-0",
  "w-1/12",
  "w-1/6",
  "w-1/4",
  "w-1/3",
  "w-5/12",
  "w-1/2",
  "w-7/12",
  "w-2/3",
  "w-3/4",
  "w-5/6",
  "w-11/12",
  "w-full",
] as const;

function getProgressWidthClass(progressPercent: number): string {
  if (progressPercent <= 0) return PROGRESS_WIDTH_CLASSES[0];
  if (progressPercent >= 100) return PROGRESS_WIDTH_CLASSES[12];
  const step = Math.max(1, Math.min(11, Math.round((progressPercent / 100) * 12)));
  return PROGRESS_WIDTH_CLASSES[step];
}

export interface StorefrontCartBarProps {
  locale: SupportedLocale;
  dict: StorefrontDictionary;
  minOrderAmount?: number;
}

export function StorefrontCartBar({ locale, dict, minOrderAmount = 0 }: StorefrontCartBarProps) {
  const { totalCount, totalAmountInCents } = useCart();

  if (totalCount === 0) {
    return null;
  }

  const itemText = totalCount === 1 ? dict.item : dict.items;
  const hasMinimumOrder = minOrderAmount > 0;
  const isMinimumReached = hasMinimumOrder && totalAmountInCents >= minOrderAmount;
  const progressPercent = hasMinimumOrder
    ? Math.min(100, Math.round((totalAmountInCents / minOrderAmount) * 100))
    : 0;
  const shortfall = hasMinimumOrder ? Math.max(0, minOrderAmount - totalAmountInCents) : 0;
  const minimumOrderStatusText = hasMinimumOrder
    ? isMinimumReached
      ? dict.minimumOrderReached
      : dict.addMoreForMinimum.replace("{amount}", formatMoney(shortfall, locale))
    : "";
  const progressWidthClass = getProgressWidthClass(progressPercent);

  return (
    <div
      className="bottom-sticky-safe sticky z-30 mt-6 w-full"
      data-testid="storefront-cart-bar"
      data-count={totalCount}
    >
      <div className="border-border bg-card/95 mx-auto flex max-w-4xl flex-col overflow-hidden rounded-xl border shadow-lg backdrop-blur-md dark:shadow-black/40">
        <div className="flex items-center justify-between gap-4 p-3.5">
          <div className="flex items-center gap-3">
            <div className="bg-primary text-primary-foreground relative flex h-10 w-10 items-center justify-center rounded-lg">
              <ShoppingCart className="h-5 w-5" aria-hidden="true" />
              <span
                aria-hidden="true"
                className="bg-secondary text-secondary-foreground border-card text-caption absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full border-2 px-1 font-bold tabular-nums"
              >
                {totalCount}
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-foreground text-sm font-semibold tabular-nums">
                {totalCount} {itemText}
              </span>
              <span className="text-muted-foreground text-xs font-bold tabular-nums">
                {formatMoney(totalAmountInCents, locale)}
              </span>
            </div>
          </div>

          <Link
            href={`/${locale}/cart`}
            data-testid="storefront-cart-bar-view-cart"
            className="bg-primary text-primary-foreground focus-visible:ring-ring flex min-h-11 items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold shadow-xs transition-opacity hover:opacity-95 focus-visible:ring-2 focus-visible:outline-hidden"
          >
            <span>{dict.viewCart}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        {hasMinimumOrder && (
          <div className="border-border/60 flex flex-col gap-1 border-t px-3.5 py-2">
            <div
              aria-live="polite"
              data-testid="cart-bar-minimum-order-status"
              className={`text-caption flex items-center gap-1.5 font-medium ${
                isMinimumReached ? "text-primary" : "text-muted-foreground"
              }`}
            >
              {isMinimumReached && (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{minimumOrderStatusText}</span>
            </div>
            <div
              role="progressbar"
              aria-label={dict.minimumOrderProgress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressPercent}
              data-testid="cart-bar-minimum-order-progress"
              className="bg-muted h-1.5 w-full overflow-hidden rounded-full"
            >
              <div
                data-testid="cart-bar-minimum-order-fill"
                className={`h-full rounded-full transition-all duration-300 motion-reduce:transition-none ${progressWidthClass} ${
                  isMinimumReached ? "bg-primary" : "bg-primary/75"
                }`}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
