import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCsp, buildSecurityHeaders } from "../security-headers";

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

    for (const badDsn of [undefined, "", "not-a-url", "javascript:alert(1)"]) {
      const cleanCsp = buildCsp({ ...base, sentryDsn: badDsn });
      expect(cleanCsp).toContain(
        "connect-src 'self' https://abc.supabase.co wss://abc.supabase.co;",
      );
    }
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

  it("adds exact Sentry DSN origin to CSP and keeps browser source maps disabled without auth token", async () => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATA_SOURCE", "supabase");
    vi.stubEnv("APP_ENV", "staging");
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "sha-xyz");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "https://public@o12345.ingest.de.sentry.io/67890");
    vi.stubEnv("SENTRY_AUTH_TOKEN", "");
    const { default: nextConfig } = await import("../../../next.config");
    const rules = await nextConfig.headers?.();
    const globalRule = rules?.find((rule) => rule.source === "/:path*");
    const csp = globalRule?.headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "";

    expect(nextConfig.env?._SENTRY_ENABLED).toBe("1");
    expect(nextConfig.env?._SENTRY_ENVIRONMENT).toBe("staging");
    expect(nextConfig.env?._SENTRY_RELEASE).toBe("sha-xyz");
    expect(nextConfig.productionBrowserSourceMaps).toBeUndefined();
    expect(csp).toContain("https://o12345.ingest.de.sentry.io");
  });
});
