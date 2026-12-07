"use client";

import * as Sentry from "@sentry/nextjs";
import {
  isErrorMonitoringEnabled,
  NO_PII_DATA_COLLECTION,
  parseSentryDsn,
  readClientMonitoringEnv,
  resolveSentryEnvironment,
  resolveSentryRelease,
  type MonitoringEnvSource,
} from "./config";
import { scrubSentryBreadcrumb, scrubSentryEvent, scrubUrlOrPath } from "./scrub";

let initialized = false;

/**
 * Initializes Sentry on the browser if and only if monitoring is enabled (DSN set and not
 * dev/test/mock/E2E). Tracing and Session Replay remain disabled to preserve free-tier quota
 * and prevent unintended PII capture.
 */
export function initBrowserMonitoring(envOverride?: MonitoringEnvSource): boolean {
  const source = envOverride ?? readClientMonitoringEnv();
  if (!isErrorMonitoringEnabled(source)) return false;

  const dsn = parseSentryDsn(source.NEXT_PUBLIC_SENTRY_DSN);
  if (!dsn) return false;
  if (initialized) return true;

  Sentry.init({
    dsn,
    enabled: true,
    environment: resolveSentryEnvironment(source),
    release: resolveSentryRelease(source),
    dataCollection: { ...NO_PII_DATA_COLLECTION },
    tracesSampleRate: undefined,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    integrations: (defaults) =>
      defaults.filter((integration) => integration.name !== "BrowserTracing"),
    beforeSend: (event) => scrubSentryEvent(event),
    beforeBreadcrumb: (breadcrumb) => scrubSentryBreadcrumb(breadcrumb),
  });

  initialized = true;
  return true;
}

export function captureBrowserException(
  error: unknown,
  context: { boundary: string },
  envOverride?: MonitoringEnvSource,
): void {
  if (!initBrowserMonitoring(envOverride)) return;

  const route =
    Sentry.resolveCurrentRoute() ??
    (typeof window !== "undefined" ? scrubUrlOrPath(window.location.pathname) : undefined);

  Sentry.withScope((scope) => {
    scope.setTag("boundary", context.boundary);
    if (route) scope.setTag("route", route);
    Sentry.captureException(error);
  });
}
