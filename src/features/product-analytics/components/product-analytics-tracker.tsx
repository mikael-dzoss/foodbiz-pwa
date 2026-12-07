"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { subscribeFeatureInterest } from "@/domain/features";
import type { SupportedLocale } from "@/domain/i18n";
import {
  detectDeviceClass,
  extractReferrerHost,
  normalizeAnalyticsPath,
  shouldSkipAnalyticsForPrivacy,
  type AnalyticsSurface,
  type RecordAnalyticsEventInput,
} from "@/domain/product-analytics";
import { recordAnalyticsEventAction } from "../actions";

export interface ProductAnalyticsTrackerProps {
  readonly surface: AnalyticsSurface;
  readonly locale: SupportedLocale;
  readonly enabled?: boolean;
  readonly onRecordEvent?: (input: RecordAnalyticsEventInput) => Promise<unknown>;
}

function sendSilently(
  sender: (input: RecordAnalyticsEventInput) => Promise<unknown>,
  payload: RecordAnalyticsEventInput,
): void {
  try {
    void Promise.resolve(sender(payload)).catch(() => {});
  } catch {
    // Non-blocking telemetry
  }
}

/**
 * Mounts in both root shells (`[locale]/layout.tsx` and `manage/layout.tsx`) to emit
 * cookieless page views on route change and forward `feature_interest` events from `SoonItem`.
 * Honours Do-Not-Track / Global Privacy Control and never blocks navigation.
 */
export function ProductAnalyticsTracker({
  surface,
  locale,
  enabled = true,
  onRecordEvent = recordAnalyticsEventAction,
}: ProductAnalyticsTrackerProps) {
  const pathname = usePathname();
  const lastTrackedPathRef = useRef<string | null>(null);
  const currentNormalizedPathRef = useRef<string | null>(null);
  const senderRef = useRef(onRecordEvent);

  useEffect(() => {
    senderRef.current = onRecordEvent;
  }, [onRecordEvent]);

  useEffect(() => {
    const normalized = normalizeAnalyticsPath(pathname);
    currentNormalizedPathRef.current = normalized;

    if (!enabled || !normalized || shouldSkipAnalyticsForPrivacy()) {
      return;
    }

    if (lastTrackedPathRef.current === normalized) {
      return;
    }
    lastTrackedPathRef.current = normalized;

    const referrerHost =
      typeof document !== "undefined" && typeof window !== "undefined"
        ? extractReferrerHost(document.referrer, window.location.host)
        : null;
    const deviceClass =
      typeof window !== "undefined" && typeof navigator !== "undefined"
        ? detectDeviceClass(window.innerWidth, navigator.userAgent)
        : null;

    sendSilently(senderRef.current, {
      kind: "page_view",
      surface,
      path: normalized,
      locale,
      referrerHost,
      deviceClass,
    });
  }, [enabled, locale, pathname, surface]);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    return subscribeFeatureInterest((featureKey) => {
      if (shouldSkipAnalyticsForPrivacy()) {
        return;
      }

      const fallbackPath =
        typeof window !== "undefined" ? normalizeAnalyticsPath(window.location.pathname) : null;
      const path = currentNormalizedPathRef.current ?? fallbackPath;
      if (!path) {
        return;
      }

      const deviceClass =
        typeof window !== "undefined" && typeof navigator !== "undefined"
          ? detectDeviceClass(window.innerWidth, navigator.userAgent)
          : null;

      sendSilently(senderRef.current, {
        kind: "feature_interest",
        surface,
        path,
        featureKey,
        locale,
        referrerHost: null,
        deviceClass,
      });
    });
  }, [enabled, locale, surface]);

  return null;
}
