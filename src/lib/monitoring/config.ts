/**
 * Client-safe environment and enablement helpers for Sentry error monitoring (#109).
 * Deliberately free of Sentry, Next.js, zod, `server-only`, and build/auth secrets so browser
 * bundles, `instrumentation-client.ts`, `next.config.ts`, and security headers can share it safely.
 */

const SENTRY_ORIGIN_RE = /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i;

export interface MonitoringEnvSource {
  readonly NEXT_PUBLIC_SENTRY_DSN?: string;
  readonly SENTRY_ENVIRONMENT?: string;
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

export function nonEmptyMonitoringValue(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Extracts a strict HTTPS ingest origin from a Sentry DSN (`https://<host>[:port]`).
 * Rejects `http:` URLs and host-injection characters (`;`, `,`, spaces, percent-encoded spaces),
 * and strips any DSN userinfo from the returned origin.
 */
export function parseSentryOrigin(raw: string | undefined): string | undefined {
  const trimmed = nonEmptyMonitoringValue(raw);
  if (!trimmed) return undefined;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:") return undefined;
    if (!SENTRY_ORIGIN_RE.test(url.origin)) return undefined;
    return url.origin;
  } catch {
    return undefined;
  }
}

export function parseSentryDsn(raw: string | undefined): string | undefined {
  const trimmed = nonEmptyMonitoringValue(raw);
  if (!trimmed) return undefined;
  return parseSentryOrigin(trimmed) !== undefined ? trimmed : undefined;
}

function isTruthyFlag(value: string | undefined): boolean {
  const normalized = nonEmptyMonitoringValue(value)?.toLowerCase();
  return Boolean(normalized && normalized !== "0" && normalized !== "false");
}

/**
 * Reads client-safe monitoring env values statically so Next.js can inline `NEXT_PUBLIC_*`,
 * `NODE_ENV`, and build-injected `_SENTRY_*` keys into browser bundles without referencing server
 * auth secrets.
 */
export function readClientMonitoringEnv(): MonitoringEnvSource {
  return {
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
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
 * Error monitoring is active ONLY when a valid `https:` DSN is configured and the runtime is
 * neither local dev, test, mock data source, nor an E2E test-hook run.
 */
export function isErrorMonitoringEnabled(
  source: MonitoringEnvSource = readClientMonitoringEnv(),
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
  source: MonitoringEnvSource = readClientMonitoringEnv(),
): string {
  return (
    nonEmptyMonitoringValue(source.SENTRY_ENVIRONMENT) ??
    nonEmptyMonitoringValue(source._SENTRY_ENVIRONMENT) ??
    nonEmptyMonitoringValue(source.APP_ENV) ??
    nonEmptyMonitoringValue(source.VERCEL_ENV) ??
    nonEmptyMonitoringValue(source.NODE_ENV) ??
    "production"
  );
}

export function resolveSentryRelease(
  source: MonitoringEnvSource = readClientMonitoringEnv(),
): string | undefined {
  return (
    nonEmptyMonitoringValue(source.VERCEL_GIT_COMMIT_SHA) ??
    nonEmptyMonitoringValue(source._SENTRY_RELEASE)
  );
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
