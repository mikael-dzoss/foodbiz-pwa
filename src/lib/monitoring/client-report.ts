"use client";

import { isErrorMonitoringEnabled, readMonitoringEnv } from "./config";

/**
 * Lightweight browser error-reporting bridge for `error.tsx` and `global-error.tsx`.
 * Checks `isErrorMonitoringEnabled()` before dynamically importing `@sentry/nextjs`, so when the
 * DSN is unset (or in dev/test/mock) zero Sentry SDK code is bundled or executed.
 */
export function reportClientError(error: unknown, boundary: string): void {
  if (!isErrorMonitoringEnabled(readMonitoringEnv())) return;
  void import("./client")
    .then(({ captureBrowserException }) => {
      captureBrowserException(error, { boundary });
    })
    .catch(() => {
      // Monitoring failures must never mask the error boundary UI.
    });
}
