import "server-only";

import {
  isErrorMonitoringEnabled,
  nonEmptyMonitoringValue,
  parseSentryDsn,
  readClientMonitoringEnv,
  resolveSentryEnvironment,
  resolveSentryRelease,
  type MonitoringEnvSource,
} from "./config";

export interface ServerMonitoringEnvSource extends MonitoringEnvSource {
  readonly SENTRY_AUTH_TOKEN?: string;
  readonly SENTRY_ORG?: string;
  readonly SENTRY_PROJECT?: string;
}

export interface SentryBuildFlags {
  readonly monitoringEnabled: boolean;
  readonly hasAuthToken: boolean;
  readonly sentryDsn: string | undefined;
  readonly environment: string;
  readonly release: string | undefined;
  readonly org: string | undefined;
  readonly project: string | undefined;
  readonly authToken: string | undefined;
}

/**
 * Server-only env reader for Node/Edge monitoring runtimes (`server.ts`, `instrumentation.ts`).
 * Includes `SENTRY_ENVIRONMENT` and build/CI upload config so client bundles never reference auth tokens.
 */
export function readServerMonitoringEnv(): ServerMonitoringEnvSource {
  return {
    ...readClientMonitoringEnv(),
    SENTRY_ENVIRONMENT: process.env.SENTRY_ENVIRONMENT,
    SENTRY_AUTH_TOKEN: process.env.SENTRY_AUTH_TOKEN,
    SENTRY_ORG: process.env.SENTRY_ORG,
    SENTRY_PROJECT: process.env.SENTRY_PROJECT,
  };
}

export function getSentryBuildFlags(
  source: ServerMonitoringEnvSource = readServerMonitoringEnv(),
): SentryBuildFlags {
  const authToken = nonEmptyMonitoringValue(source.SENTRY_AUTH_TOKEN);
  return {
    monitoringEnabled: isErrorMonitoringEnabled(source),
    hasAuthToken: authToken !== undefined,
    sentryDsn: parseSentryDsn(source.NEXT_PUBLIC_SENTRY_DSN),
    environment: resolveSentryEnvironment(source),
    release: resolveSentryRelease(source),
    org: nonEmptyMonitoringValue(source.SENTRY_ORG),
    project: nonEmptyMonitoringValue(source.SENTRY_PROJECT),
    authToken,
  };
}
