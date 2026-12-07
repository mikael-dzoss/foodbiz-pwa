import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isErrorMonitoringEnabled,
  parseSentryDsn,
  parseSentryOrigin,
  readClientMonitoringEnv,
  resolveSentryEnvironment,
  resolveSentryRelease,
  type MonitoringEnvSource,
} from "../config";
import { getSentryBuildFlags, readServerMonitoringEnv } from "../server-config";

const DSN = "https://publickey@o12345.ingest.de.sentry.io/67890";

const productionEnv: MonitoringEnvSource = {
  NEXT_PUBLIC_SENTRY_DSN: DSN,
  NODE_ENV: "production",
  DATA_SOURCE: "supabase",
  VERCEL_ENV: "production",
  VERCEL_GIT_COMMIT_SHA: "abcdef1234567890",
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("parseSentryOrigin and parseSentryDsn", () => {
  it("accepts strict https origins with optional port and strips userinfo from origin", () => {
    expect(parseSentryOrigin(DSN)).toBe("https://o12345.ingest.de.sentry.io");
    expect(parseSentryDsn(DSN)).toBe(DSN);

    const upperAndPort = "https://publickey@O12345.INGEST.SENTRY.IO:8443/67890";
    expect(parseSentryOrigin(upperAndPort)).toBe("https://o12345.ingest.sentry.io:8443");
    expect(parseSentryDsn(`  ${upperAndPort}  `)).toBe(upperAndPort);

    // Userinfo containing host-like separators must never leak into the origin
    const weirdUserinfo = "https://user;sandbox:pass@o12345.ingest.sentry.io/67890";
    expect(parseSentryOrigin(weirdUserinfo)).toBe("https://o12345.ingest.sentry.io");
    expect(parseSentryDsn(weirdUserinfo)).toBe(weirdUserinfo);
  });

  it("rejects http DSNs and host-injection characters (;, comma, space, non-https)", () => {
    for (const badDsn of [
      undefined,
      "",
      "   ",
      "not-a-dsn",
      "javascript:alert(1)",
      "http://public@o12345.ingest.sentry.io/67890",
      "https://x.com;sandbox,y.io/1",
      "https://x.com;sandbox/1",
      "https://x.com,y.io/1",
      "https://x.com y.io/1",
      "https://x%20y.com/1",
      "https://user@x.com;sandbox/1",
    ]) {
      expect(parseSentryOrigin(badDsn)).toBeUndefined();
      expect(parseSentryDsn(badDsn)).toBeUndefined();
    }
  });
});

describe("isErrorMonitoringEnabled", () => {
  it("returns true only in non-dev, non-test, non-mock production with a valid https DSN", () => {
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

  it("returns false when DSN is unset, blank, http, or contains host-injection characters", () => {
    for (const badDsn of [
      undefined,
      "   ",
      "not-a-dsn",
      "javascript:alert(1)",
      "http://public@o12345.ingest.sentry.io/67890",
      "https://x.com;sandbox,y.io/1",
      "https://x.com,y.io/1",
      "https://x.com y.io/1",
      "https://x%20y.com/1",
    ]) {
      expect(isErrorMonitoringEnabled({ ...productionEnv, NEXT_PUBLIC_SENTRY_DSN: badDsn })).toBe(
        false,
      );
    }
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

describe("client vs server monitoring config split", () => {
  it("reads client env without build/auth secrets and server env with auth/org/project", () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", DSN);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SENTRY_ENVIRONMENT", "staging");
    vi.stubEnv("SENTRY_AUTH_TOKEN", "sntrys_test_token");
    vi.stubEnv("SENTRY_ORG", "foodbiz");
    vi.stubEnv("SENTRY_PROJECT", "foodbiz-pwa");

    const clientEnv = readClientMonitoringEnv();
    expect(clientEnv.NEXT_PUBLIC_SENTRY_DSN).toBe(DSN);
    expect(Object.keys(clientEnv)).not.toContain("SENTRY_AUTH_TOKEN");
    expect(Object.keys(clientEnv)).not.toContain("SENTRY_ORG");
    expect(Object.keys(clientEnv)).not.toContain("SENTRY_PROJECT");

    const serverEnv = readServerMonitoringEnv();
    expect(serverEnv.SENTRY_ENVIRONMENT).toBe("staging");
    expect(serverEnv.SENTRY_AUTH_TOKEN).toBe("sntrys_test_token");
    expect(serverEnv.SENTRY_ORG).toBe("foodbiz");
    expect(serverEnv.SENTRY_PROJECT).toBe("foodbiz-pwa");
  });

  it("keeps SENTRY_AUTH_TOKEN/ORG/PROJECT out of client-bundled modules and marks server-config server-only", () => {
    for (const rel of [
      "src/lib/monitoring/config.ts",
      "src/lib/monitoring/client.ts",
      "src/lib/monitoring/client-report.ts",
      "src/instrumentation-client.ts",
    ]) {
      const source = readFileSync(resolve(process.cwd(), rel), "utf8");
      expect(source).not.toMatch(/SENTRY_AUTH_TOKEN|SENTRY_ORG|SENTRY_PROJECT/);
    }

    const serverConfig = readFileSync(
      resolve(process.cwd(), "src/lib/monitoring/server-config.ts"),
      "utf8",
    );
    expect(serverConfig).toMatch(/import\s+["']server-only["']/);
  });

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
