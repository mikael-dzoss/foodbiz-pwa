/**
 * Environment and enablement helpers for Sentry error monitoring (#109).
 * Deliberately free of Sentry/Next/zod imports so `next.config.ts`, `instrumentation.ts`,
 * `instrumentation-client.ts`, and lightweight client error boundaries can share it safely.
 */

export interface MonitoringEnvSource {
  readonly NEXT_PUBLIC_SENTRY_DSN?: string;
  readonly SENTRY_ENVIRONMENT?: string;
  readonly SENTRY_AUTH_TOKEN?: string;
  readonly SENTRY_ORG?: string;
  readonly SENTRY_PROJECT?: string;
  readonly APP_ENV?: string;
  readonly VERCEL_ENV?: string;
  readonly VERCEL_GIT_COMMIT_SHA?: string;
  readonly NODE_ENV?: string;
  readonly DATA_SOURCE?: string;
  readonly E2E_TEST_HOOKS?: string;
  readonly _SENTRY_ENABLED?: string;
  readonly _SENTRY_ENVIRONMENT?: string;
  readonly _SENTRY_RELEASE?: string;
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

function nonEmpty(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function parseSentryDsn(raw: string | undefined): string | undefined {
  const trimmed = nonEmpty(raw);
  if (!trimmed) return undefined;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    return trimmed;
  } catch {
    return undefined;
  }
}

function isTruthyFlag(value: string | undefined): boolean {
  const normalized = nonEmpty(value)?.toLowerCase();
  return Boolean(normalized && normalized !== "0" && normalized !== "false");
}

/**
 * Reads monitoring env values statically so Next.js can inline `NEXT_PUBLIC_*`, `NODE_ENV`, and
 * build-injected `_SENTRY_*` keys into browser bundles while reading live server vars in Node/Edge.
 */
export function readMonitoringEnv(): MonitoringEnvSource {
  return {
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
    SENTRY_ENVIRONMENT: process.env.SENTRY_ENVIRONMENT,
    SENTRY_AUTH_TOKEN: process.env.SENTRY_AUTH_TOKEN,
    SENTRY_ORG: process.env.SENTRY_ORG,
    SENTRY_PROJECT: process.env.SENTRY_PROJECT,
    APP_ENV: process.env.APP_ENV,
    VERCEL_ENV: process.env.VERCEL_ENV,
    VERCEL_GIT_COMMIT_SHA: process.env.VERCEL_GIT_COMMIT_SHA,
    NODE_ENV: process.env.NODE_ENV,
    DATA_SOURCE: process.env.DATA_SOURCE,
    E2E_TEST_HOOKS: process.env.E2E_TEST_HOOKS,
    _SENTRY_ENABLED: process.env._SENTRY_ENABLED,
    _SENTRY_ENVIRONMENT: process.env._SENTRY_ENVIRONMENT,
    _SENTRY_RELEASE: process.env._SENTRY_RELEASE,
  };
}

/**
 * Error monitoring is active ONLY when a valid DSN is configured and the runtime is neither
 * local dev, test, mock data source, nor an E2E test-hook run.
 */
export function isErrorMonitoringEnabled(
  source: MonitoringEnvSource = readMonitoringEnv(),
): boolean {
  if (source._SENTRY_ENABLED === "0") return false;
  if (source.NODE_ENV !== "production") return false;
  if (source.APP_ENV === "development" || source.APP_ENV === "test") return false;
  if (source.VERCEL_ENV === "development") return false;
  if (source.DATA_SOURCE === "mock") return false;
  if (isTruthyFlag(source.E2E_TEST_HOOKS)) return false;
  return parseSentryDsn(source.NEXT_PUBLIC_SENTRY_DSN) !== undefined;
}

export function resolveSentryEnvironment(
  source: MonitoringEnvSource = readMonitoringEnv(),
): string {
  return (
    nonEmpty(source.SENTRY_ENVIRONMENT) ??
    nonEmpty(source._SENTRY_ENVIRONMENT) ??
    nonEmpty(source.APP_ENV) ??
    nonEmpty(source.VERCEL_ENV) ??
    nonEmpty(source.NODE_ENV) ??
    "production"
  );
}

export function resolveSentryRelease(
  source: MonitoringEnvSource = readMonitoringEnv(),
): string | undefined {
  return nonEmpty(source.VERCEL_GIT_COMMIT_SHA) ?? nonEmpty(source._SENTRY_RELEASE);
}

export function getSentryBuildFlags(
  source: MonitoringEnvSource = readMonitoringEnv(),
): SentryBuildFlags {
  const authToken = nonEmpty(source.SENTRY_AUTH_TOKEN);
  return {
    monitoringEnabled: isErrorMonitoringEnabled(source),
    hasAuthToken: authToken !== undefined,
    sentryDsn: parseSentryDsn(source.NEXT_PUBLIC_SENTRY_DSN),
    environment: resolveSentryEnvironment(source),
    release: resolveSentryRelease(source),
    org: nonEmpty(source.SENTRY_ORG),
    project: nonEmpty(source.SENTRY_PROJECT),
    authToken,
  };
}

/** Strict Sentry v11 `dataCollection` defaults: collect zero PII, cookies, headers, bodies, or query params. */
export const NO_PII_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [] as never[],
  urlQueryParams: false,
  databaseQueryData: false,
  stackFrameVariables: false,
  queues: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
} as const;
