"use client";

import { useState, useSyncExternalStore } from "react";
import { AlertTriangle, X } from "lucide-react";
import type { StorefrontDictionary } from "@/domain/i18n";
import { Button } from "@/components/ui/button";

export const BETA_BANNER_DISMISSED_KEY = "foodbiz_beta_banner_dismissed";

const betaBannerListeners = new Set<() => void>();

function subscribeBetaBanner(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  betaBannerListeners.add(callback);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === BETA_BANNER_DISMISSED_KEY) {
      callback();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    betaBannerListeners.delete(callback);
    window.removeEventListener("storage", handleStorage);
  };
}

function getBetaBannerDismissedSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(BETA_BANNER_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function getBetaBannerServerSnapshot(): boolean {
  return false;
}

export interface StorefrontBetaBannerProps {
  dict: StorefrontDictionary;
  enabled?: boolean;
}

/**
 * Slim top storefront banner displayed when BETA_MODE is enabled.
 * Dismissible for the current browser session via sessionStorage.
 */
export function StorefrontBetaBanner({ dict, enabled = true }: StorefrontBetaBannerProps) {
  const [dismissedFallback, setDismissedFallback] = useState(false);
  const dismissedInSession = useSyncExternalStore(
    subscribeBetaBanner,
    getBetaBannerDismissedSnapshot,
    getBetaBannerServerSnapshot,
  );

  if (!enabled || dismissedInSession || dismissedFallback) {
    return null;
  }

  const handleDismiss = () => {
    setDismissedFallback(true);
    try {
      window.sessionStorage.setItem(BETA_BANNER_DISMISSED_KEY, "1");
    } catch {
      // Restricted browser contexts may block sessionStorage; local fallback keeps it hidden.
    }
    betaBannerListeners.forEach((listener) => listener());
  };

  return (
    <div
      role="region"
      aria-label={dict.betaBannerLabel}
      data-testid="storefront-beta-banner"
      className="border-warning/30 bg-warning-soft text-warning-soft-foreground pt-safe-min-1 border-b pb-1"
    >
      <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 px-4 sm:px-6">
        <div className="text-label-sm flex min-w-0 flex-1 items-center gap-2 py-1">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0">{dict.betaDemoBanner}</span>
        </div>
        <Button
          variant="unstyled"
          size="none"
          type="button"
          onClick={handleDismiss}
          aria-label={dict.dismissBetaBanner}
          data-testid="storefront-beta-dismiss"
          className="hover:bg-warning/15 active:bg-warning/25 focus-visible:ring-ring flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:ring-2 focus-visible:outline-hidden"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
