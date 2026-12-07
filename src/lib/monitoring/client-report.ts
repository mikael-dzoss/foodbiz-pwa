"use client";

import { isErrorMonitoringEnabled, readClientMonitoringEnv } from "./config";

const reportedErrorObjects = new WeakSet<object>();
const reportedNonObjectErrors = new Set<string>();

function isReportableObject(value: unknown): value is object {
  return (typeof value === "object" && value !== null) || typeof value === "function";
}

function markAsReported(error: unknown): boolean {
  if (isReportableObject(error)) {
    if (reportedErrorObjects.has(error)) return false;
    reportedErrorObjects.add(error);
    return true;
  }
  const key = String(error);
  if (reportedNonObjectErrors.has(key)) return false;
  reportedNonObjectErrors.add(key);
  return true;
}

/**
 * Lightweight browser error-reporting bridge for `error.tsx` and `global-error.tsx`.
 * Checks `isErrorMonitoringEnabled()` before dynamically importing `@sentry/nextjs`, so when the
 * DSN is unset (or in dev/test/mock) zero Sentry SDK code is bundled or executed.
 * Deduplicates repeated object references (React StrictMode / sibling boundaries) via a module
 * `WeakSet` and non-object values once per string per page load.
 */
export function reportClientError(error: unknown, boundary: string): void {
  if (!isErrorMonitoringEnabled(readClientMonitoringEnv())) return;
  if (!markAsReported(error)) return;
  void import("./client")
    .then(({ captureBrowserException }) => {
      captureBrowserException(error, { boundary });
    })
    .catch(() => {
      // Monitoring failures must never mask the error boundary UI.
    });
}
