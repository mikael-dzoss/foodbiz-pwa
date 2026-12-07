import { describe, expect, it } from "vitest";
import {
  getSentryBuildFlags,
  isErrorMonitoringEnabled,
  resolveSentryEnvironment,
  resolveSentryRelease,
  type MonitoringEnvSource,
} from "../config";

const DSN = "https://publickey@o12345.ingest.de.sentry.io/67890";

const productionEnv: MonitoringEnvSource = {
  NEXT_PUBLIC_SENTRY_DSN: DSN,
  NODE_ENV: "production",
  DATA_SOURCE: "supabase",
  VERCEL_ENV: "production",
  VERCEL_GIT_COMMIT_SHA: "abcdef1234567890",
};

describe("isErrorMonitoringEnabled", () => {
  it("returns true only in non-dev, non-test, non-mock production with a valid DSN", () => {
    expect(isErrorMonitoringEnabled(productionEnv)).toBe(true);
    expect(
      isErrorMonitoringEnabled({
        ...productionEnv,
        APP_ENV: "staging",
        VERCEL_ENV: "preview",
      }),
    ).toBe(true);
    expect(
      isErrorMonitoringEnabled({
        ...productionEnv,
        DATA_SOURCE: undefined,
      }),
    ).toBe(true);
  });

  it("returns false when DSN is unset, blank, or invalid", () => {
    expect(isErrorMonitoringEnabled({ ...productionEnv, NEXT_PUBLIC_SENTRY_DSN: undefined })).toBe(
      false,
    );
    expect(isErrorMonitoringEnabled({ ...productionEnv, NEXT_PUBLIC_SENTRY_DSN: "   " })).toBe(
      false,
    );
    expect(
      isErrorMonitoringEnabled({ ...productionEnv, NEXT_PUBLIC_SENTRY_DSN: "not-a-dsn" }),
    ).toBe(false);
    expect(
      isErrorMonitoringEnabled({ ...productionEnv, NEXT_PUBLIC_SENTRY_DSN: "javascript:alert(1)" }),
    ).toBe(false);
  });

  it("returns false in local dev, test, mock mode, and E2E test hooks regardless of DSN", () => {
    expect(isErrorMonitoringEnabled({ ...productionEnv, NODE_ENV: "development" })).toBe(false);
    expect(isErrorMonitoringEnabled({ ...productionEnv, NODE_ENV: "test" })).toBe(false);
    expect(isErrorMonitoringEnabled({ ...productionEnv, NODE_ENV: undefined })).toBe(false);
    expect(isErrorMonitoringEnabled({ ...productionEnv, APP_ENV: "development" })).toBe(false);
    expect(isErrorMonitoringEnabled({ ...productionEnv, APP_ENV: "test" })).toBe(false);
    expect(isErrorMonitoringEnabled({ ...productionEnv, VERCEL_ENV: "development" })).toBe(false);
    expect(isErrorMonitoringEnabled({ ...productionEnv, DATA_SOURCE: "mock" })).toBe(false);
    expect(isErrorMonitoringEnabled({ ...productionEnv, E2E_TEST_HOOKS: "1" })).toBe(false);
    expect(isErrorMonitoringEnabled({ ...productionEnv, E2E_TEST_HOOKS: "true" })).toBe(false);
    expect(isErrorMonitoringEnabled({ ...productionEnv, _SENTRY_ENABLED: "0" })).toBe(false);
  });
});

describe("resolveSentryEnvironment", () => {
  it("prefers SENTRY_ENVIRONMENT, then _SENTRY_ENVIRONMENT, APP_ENV, VERCEL_ENV, NODE_ENV", () => {
    expect(
      resolveSentryEnvironment({
        SENTRY_ENVIRONMENT: " preview ",
        _SENTRY_ENVIRONMENT: "staging",
        APP_ENV: "staging",
        VERCEL_ENV: "preview",
        NODE_ENV: "production",
      }),
    ).toBe("preview");

    expect(
      resolveSentryEnvironment({
        _SENTRY_ENVIRONMENT: "staging",
        APP_ENV: "production",
        VERCEL_ENV: "preview",
      }),
    ).toBe("staging");

    expect(
      resolveSentryEnvironment({
        APP_ENV: "staging",
        VERCEL_ENV: "preview",
        NODE_ENV: "production",
      }),
    ).toBe("staging");

    expect(
      resolveSentryEnvironment({
        VERCEL_ENV: "preview",
        NODE_ENV: "production",
      }),
    ).toBe("preview");

    expect(resolveSentryEnvironment({ NODE_ENV: "production" })).toBe("production");
  });
});

describe("resolveSentryRelease", () => {
  it("resolves VERCEL_GIT_COMMIT_SHA or build-inlined release, ignoring blanks", () => {
    expect(resolveSentryRelease({ VERCEL_GIT_COMMIT_SHA: " sha123 " })).toBe("sha123");
    expect(resolveSentryRelease({ VERCEL_GIT_COMMIT_SHA: "   ", _SENTRY_RELEASE: "sha456" })).toBe(
      "sha456",
    );
    expect(resolveSentryRelease({})).toBeUndefined();
  });
});

describe("getSentryBuildFlags", () => {
  it("derives build flags cleanly for source map upload gating", () => {
    const flags = getSentryBuildFlags({
      ...productionEnv,
      SENTRY_AUTH_TOKEN: " sntrys_test_token ",
      SENTRY_ORG: " foodbiz ",
      SENTRY_PROJECT: " foodbiz-pwa ",
      SENTRY_ENVIRONMENT: "staging",
    });
    expect(flags).toEqual({
      monitoringEnabled: true,
      hasAuthToken: true,
      sentryDsn: DSN,
      environment: "staging",
      release: "abcdef1234567890",
      org: "foodbiz",
      project: "foodbiz-pwa",
      authToken: "sntrys_test_token",
    });

    const disabled = getSentryBuildFlags({ NODE_ENV: "production", DATA_SOURCE: "supabase" });
    expect(disabled.monitoringEnabled).toBe(false);
    expect(disabled.hasAuthToken).toBe(false);
    expect(disabled.sentryDsn).toBeUndefined();
  });
});
