import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCsp, buildSecurityHeaders, sentryIngestOrigin } from "../security-headers";

const base = { supabaseUrl: "https://abc.supabase.co", isDev: false, secureTransport: true };

describe("buildCsp", () => {
  it("production: no eval, upgrades insecure requests, frames denied", () => {
    const csp = buildCsp(base);
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("worker-src 'self'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("upgrade-insecure-requests");
  });

  it("derives Supabase hosts from the URL, including the realtime socket", () => {
    const csp = buildCsp(base);
    expect(csp).toContain("img-src 'self' data: https://abc.supabase.co");
    expect(csp).toContain("connect-src 'self' https://abc.supabase.co wss://abc.supabase.co");
    expect(csp).toContain("form-action 'self' https://abc.supabase.co https://accounts.google.com");
  });

  it("dev: allows eval and ws for a local http Supabase, no upgrade", () => {
    const csp = buildCsp({
      supabaseUrl: "http://127.0.0.1:54321",
      isDev: true,
      secureTransport: false,
    });
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain("ws://127.0.0.1:54321");
    expect(csp).not.toContain("upgrade-insecure-requests");
  });

  it("never emits wildcard sources and tolerates a missing or bad URL", () => {
    for (const supabaseUrl of [base.supabaseUrl, undefined, "not a url"]) {
      const csp = buildCsp({ ...base, supabaseUrl });
      expect(csp).not.toMatch(/(^|\s)\*|https?:\/\/\*|\*\./);
    }
    expect(buildCsp({ ...base, supabaseUrl: undefined })).toContain("connect-src 'self';");
  });

  it("fails closed in production builds when the Supabase URL is missing or invalid", () => {
    for (const supabaseUrl of [undefined, "not a url"]) {
      expect(() => buildCsp({ ...base, supabaseUrl, requireSupabase: true })).toThrow(
        /NEXT_PUBLIC_SUPABASE_URL/,
      );
    }
    expect(buildCsp({ ...base, requireSupabase: true })).toContain("https://abc.supabase.co");
  });

  it("allows only the exact Sentry ingest origin from DSN in connect-src without wildcards", () => {
    const usCsp = buildCsp({
      ...base,
      sentryDsn: "https://publickey@o12345.ingest.sentry.io/67890",
    });
    expect(usCsp).toContain(
      "connect-src 'self' https://abc.supabase.co wss://abc.supabase.co https://o12345.ingest.sentry.io;",
    );
    expect(usCsp).not.toContain("publickey");
    expect(usCsp).not.toMatch(/\*\./);

    const deCsp = buildCsp({
      ...base,
      sentryDsn: "https://publickey@o99999.ingest.de.sentry.io/11111",
    });
    expect(deCsp).toContain(
      "connect-src 'self' https://abc.supabase.co wss://abc.supabase.co https://o99999.ingest.de.sentry.io;",
    );
    expect(deCsp).not.toMatch(/\*\./);

    for (const badDsn of [
      undefined,
      "",
      "not-a-url",
      "javascript:alert(1)",
      "http://public@o12345.ingest.sentry.io/67890",
      "https://x.com;sandbox,y.io/1",
      "https://x.com;sandbox/1",
      "https://x.com,y.io/1",
      "https://x.com y.io/1",
      "https://x%20y.com/1",
      "https://user@x.com;sandbox/1",
    ]) {
      expect(sentryIngestOrigin(badDsn)).toBeNull();
      const cleanCsp = buildCsp({ ...base, sentryDsn: badDsn });
      expect(cleanCsp).toContain(
        "connect-src 'self' https://abc.supabase.co wss://abc.supabase.co;",
      );
    }

    const withUserinfo = buildCsp({
      ...base,
      sentryDsn: "https://user;sandbox:pass@o12345.ingest.sentry.io:8443/67890",
    });
    expect(withUserinfo).toContain(
      "connect-src 'self' https://abc.supabase.co wss://abc.supabase.co https://o12345.ingest.sentry.io:8443;",
    );
    expect(withUserinfo).not.toMatch(/user|sandbox|pass|@/);
  });
});

describe("buildSecurityHeaders", () => {
  const map = (o: Parameters<typeof buildSecurityHeaders>[0]) =>
    Object.fromEntries(buildSecurityHeaders(o).map((h) => [h.key, h.value]));

  it("sets the hardening headers", () => {
    const h = map(base);
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["Permissions-Policy"]).toContain("camera=()");
    expect(h["Strict-Transport-Security"]).toBe("max-age=63072000");
  });

  it("omits HSTS without secure transport", () => {
    expect(map({ ...base, secureTransport: false })["Strict-Transport-Security"]).toBeUndefined();
  });
});

describe("service worker headers", () => {
  it("sets uncached, same-origin JavaScript headers for /sw.js", async () => {
    const { default: nextConfig } = await import("../../../next.config");
    const rules = await nextConfig.headers?.();
    const serviceWorkerRule = rules?.find((rule) => rule.source === "/sw.js");
    const headers = Object.fromEntries(
      (serviceWorkerRule?.headers ?? []).map((header) => [header.key, header.value]),
    );

    expect(headers["Content-Type"]).toBe("application/javascript; charset=utf-8");
    expect(headers["Cache-Control"]).toBe("no-cache, no-store, must-revalidate");
    expect(headers["Content-Security-Policy"]).toBe("default-src 'self'; script-src 'self'");
    expect(headers["Service-Worker-Allowed"]).toBe("/");
  });
});

describe("next.config monitoring integration", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("keeps Sentry off and omits Sentry CSP host when DSN is unset", async () => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATA_SOURCE", "supabase");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");
    const { default: nextConfig } = await import("../../../next.config");
    const rules = await nextConfig.headers?.();
    const globalRule = rules?.find((rule) => rule.source === "/:path*");
    const csp = globalRule?.headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "";

    expect(nextConfig.env?._SENTRY_ENABLED).toBe("0");
    expect(nextConfig.productionBrowserSourceMaps).toBeUndefined();
    expect(csp).toContain("connect-src 'self' https://abc.supabase.co wss://abc.supabase.co;");
  });

  it("adds exact Sentry DSN origin to CSP and skips withSentryConfig wrapper without auth token", async () => {
    const withSentrySpy = vi.fn((config: unknown) => config);
    vi.doMock("@sentry/nextjs/config", () => ({ withSentryConfig: withSentrySpy }));

    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATA_SOURCE", "supabase");
    vi.stubEnv("APP_ENV", "staging");
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "sha-xyz");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "https://public@o12345.ingest.de.sentry.io/67890");
    vi.stubEnv("SENTRY_AUTH_TOKEN", "");
    try {
      const { default: nextConfig } = await import("../../../next.config");
      const rules = await nextConfig.headers?.();
      const globalRule = rules?.find((rule) => rule.source === "/:path*");
      const csp = globalRule?.headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "";

      expect(withSentrySpy).not.toHaveBeenCalled();
      expect(nextConfig.env?._SENTRY_ENABLED).toBe("1");
      expect(nextConfig.env?._SENTRY_ENVIRONMENT).toBe("staging");
      expect(nextConfig.env?._SENTRY_RELEASE).toBe("sha-xyz");
      expect(nextConfig.productionBrowserSourceMaps).toBeUndefined();
      expect(csp).toContain("https://o12345.ingest.de.sentry.io");
    } finally {
      vi.doUnmock("@sentry/nextjs/config");
    }
  });

  it("never wraps with withSentryConfig on mock/E2E/dev builds even when SENTRY_AUTH_TOKEN is present", async () => {
    for (const overrides of [
      { NODE_ENV: "production", DATA_SOURCE: "mock" },
      { NODE_ENV: "production", DATA_SOURCE: "supabase", E2E_TEST_HOOKS: "1" },
      { NODE_ENV: "development", DATA_SOURCE: "supabase" },
    ]) {
      const withSentrySpy = vi.fn((config: unknown) => config);
      vi.doMock("@sentry/nextjs/config", () => ({ withSentryConfig: withSentrySpy }));
      vi.resetModules();
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
      vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "https://public@o12345.ingest.de.sentry.io/67890");
      vi.stubEnv("SENTRY_AUTH_TOKEN", "sntrys_build_token");
      for (const [k, v] of Object.entries(overrides)) vi.stubEnv(k, v);

      try {
        const { default: nextConfig } = await import("../../../next.config");
        expect(withSentrySpy).not.toHaveBeenCalled();
        expect(nextConfig.env?._SENTRY_ENABLED).toBe("0");
        expect(nextConfig.productionBrowserSourceMaps).toBeUndefined();
      } finally {
        vi.doUnmock("@sentry/nextjs/config");
      }
    }
  });

  it("wraps with withSentryConfig only when enabled and auth token is present, disabling auto-instrumentation", async () => {
    const withSentrySpy = vi.fn((config: unknown, _opts: unknown) => config);
    vi.doMock("@sentry/nextjs/config", () => ({ withSentryConfig: withSentrySpy }));
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATA_SOURCE", "supabase");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "https://public@o12345.ingest.de.sentry.io/67890");
    vi.stubEnv("SENTRY_AUTH_TOKEN", "sntrys_build_token");
    vi.stubEnv("SENTRY_ORG", "foodbiz");
    vi.stubEnv("SENTRY_PROJECT", "foodbiz-pwa");

    try {
      await import("../../../next.config");
      expect(withSentrySpy).toHaveBeenCalledTimes(1);
      expect(withSentrySpy.mock.calls[0]?.[1]).toMatchObject({
        org: "foodbiz",
        project: "foodbiz-pwa",
        authToken: "sntrys_build_token",
        sourcemaps: { deleteSourcemapsAfterUpload: true },
        webpack: {
          autoInstrumentServerFunctions: false,
          autoInstrumentAppDirectory: false,
          autoInstrumentMiddleware: false,
        },
      });
    } finally {
      vi.doUnmock("@sentry/nextjs/config");
    }
  });
});
