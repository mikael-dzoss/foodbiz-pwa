import { describe, expect, it, vi } from "vitest";
import {
  getOptionalSentryDsn,
  getOptionalSupabaseUrl,
  getPublicEnv,
  getServerEnv,
  parseOptionalSentryDsn,
  parseOptionalSupabaseUrl,
  parsePublicEnv,
  parseServerEnv,
} from "../env";

const BUSINESS_ID = "11111111-1111-4111-8111-111111111111";

describe("parsePublicEnv", () => {
  it("returns typed values when all variables are valid", () => {
    const env = parsePublicEnv({
      NEXT_PUBLIC_SUPABASE_URL: "https://demo.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_demo",
      NEXT_PUBLIC_SITE_URL: "https://foodbiz.example.com",
    });
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe("https://demo.supabase.co");
    expect(env.NEXT_PUBLIC_SITE_URL).toBe("https://foodbiz.example.com");
  });

  it("allows omitting optional NEXT_PUBLIC_SITE_URL or passing empty string", () => {
    const envOmitted = parsePublicEnv({
      NEXT_PUBLIC_SUPABASE_URL: "https://demo.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_demo",
    });
    expect(envOmitted.NEXT_PUBLIC_SITE_URL).toBeUndefined();

    const envEmpty = parsePublicEnv({
      NEXT_PUBLIC_SUPABASE_URL: "https://demo.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_demo",
      NEXT_PUBLIC_SITE_URL: "",
    });
    expect(envEmpty.NEXT_PUBLIC_SITE_URL).toBeUndefined();
  });

  it("throws listing the invalid keys", () => {
    expect(() => parsePublicEnv({ NEXT_PUBLIC_SUPABASE_URL: "not-a-url" })).toThrow(
      /NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/,
    );
    expect(() =>
      parsePublicEnv({
        NEXT_PUBLIC_SUPABASE_URL: "https://demo.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_demo",
        NEXT_PUBLIC_SITE_URL: "not-a-valid-url",
      }),
    ).toThrow(/NEXT_PUBLIC_SITE_URL/);
  });

  it("reads from process.env via getPublicEnv", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://demo.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_key";
    process.env.NEXT_PUBLIC_SITE_URL = "http://localhost:3000";
    const env = getPublicEnv();
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe("https://demo.supabase.co");
    expect(env.NEXT_PUBLIC_SITE_URL).toBe("http://localhost:3000");
  });

  it("parses optional NEXT_PUBLIC_SUPABASE_URL cleanly via parseOptionalSupabaseUrl and getOptionalSupabaseUrl", () => {
    expect(parseOptionalSupabaseUrl("https://demo.supabase.co")).toBe("https://demo.supabase.co");
    expect(parseOptionalSupabaseUrl("  http://127.0.0.1:54321  ")).toBe("http://127.0.0.1:54321");
    expect(parseOptionalSupabaseUrl(undefined)).toBeUndefined();
    expect(parseOptionalSupabaseUrl("   ")).toBeUndefined();
    expect(parseOptionalSupabaseUrl("not-a-url")).toBeUndefined();

    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://opt.supabase.co");
    try {
      expect(getOptionalSupabaseUrl()).toBe("https://opt.supabase.co");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("parses optional NEXT_PUBLIC_SENTRY_DSN cleanly, allows valid userinfo/https, and rejects http/host-injection URLs", () => {
    const validUs = "https://public@o12345.ingest.sentry.io/67890";
    const validDe = "https://public@o12345.ingest.de.sentry.io/67890";
    const validPortAndUserinfo = "https://user;sandbox:pass@o12345.ingest.sentry.io:8443/67890";
    expect(parseOptionalSentryDsn(validUs)).toBe(validUs);
    expect(parseOptionalSentryDsn(`  ${validDe}  `)).toBe(validDe);
    expect(parseOptionalSentryDsn(validPortAndUserinfo)).toBe(validPortAndUserinfo);
    expect(parseOptionalSentryDsn(undefined)).toBeUndefined();
    expect(parseOptionalSentryDsn("   ")).toBeUndefined();

    for (const badDsn of [
      "not-a-url",
      "javascript:alert(1)",
      "http://public@o12345.ingest.sentry.io/67890",
      "https://x.com;sandbox,y.io/1",
      "https://x.com,y.io/1",
      "https://x.com y.io/1",
      "https://x%20y.com/1",
    ]) {
      expect(parseOptionalSentryDsn(badDsn)).toBeUndefined();
      expect(() =>
        parsePublicEnv({
          NEXT_PUBLIC_SUPABASE_URL: "https://demo.supabase.co",
          NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_demo",
          NEXT_PUBLIC_SENTRY_DSN: badDsn,
        }),
      ).toThrow(/NEXT_PUBLIC_SENTRY_DSN/);
    }

    const env = parsePublicEnv({
      NEXT_PUBLIC_SUPABASE_URL: "https://demo.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_demo",
      NEXT_PUBLIC_SENTRY_DSN: `  ${validDe}  `,
    });
    expect(env.NEXT_PUBLIC_SENTRY_DSN).toBe(validDe);

    const envBlank = parsePublicEnv({
      NEXT_PUBLIC_SUPABASE_URL: "https://demo.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_demo",
      NEXT_PUBLIC_SENTRY_DSN: "   ",
    });
    expect(envBlank.NEXT_PUBLIC_SENTRY_DSN).toBeUndefined();

    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", validUs);
    try {
      expect(getOptionalSentryDsn()).toBe(validUs);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("parseServerEnv", () => {
  it("defaults DATA_SOURCE to mock when omitted in non-production", () => {
    const env = parseServerEnv({ NODE_ENV: "development" });
    expect(env.DATA_SOURCE).toBe("mock");
  });

  it("accepts DATA_SOURCE=mock in development", () => {
    const env = parseServerEnv({ DATA_SOURCE: "mock", NODE_ENV: "development" });
    expect(env.DATA_SOURCE).toBe("mock");
  });

  it("accepts DATA_SOURCE=supabase in production", () => {
    const env = parseServerEnv({
      DATA_SOURCE: "supabase",
      NODE_ENV: "production",
      STOREFRONT_BUSINESS_ID: BUSINESS_ID,
    });
    expect(env.DATA_SOURCE).toBe("supabase");
    expect(env.STOREFRONT_BUSINESS_ID).toBe(BUSINESS_ID);
  });

  it("requires a valid STOREFRONT_BUSINESS_ID when DATA_SOURCE=supabase", () => {
    expect(() => parseServerEnv({ DATA_SOURCE: "supabase", NODE_ENV: "production" })).toThrow(
      /STOREFRONT_BUSINESS_ID is required/,
    );
    expect(() =>
      parseServerEnv({
        DATA_SOURCE: "supabase",
        NODE_ENV: "production",
        STOREFRONT_BUSINESS_ID: "   ",
      }),
    ).toThrow(/STOREFRONT_BUSINESS_ID is required/);
    expect(() =>
      parseServerEnv({
        DATA_SOURCE: "supabase",
        NODE_ENV: "production",
        STOREFRONT_BUSINESS_ID: "not-a-uuid",
      }),
    ).toThrow(/STOREFRONT_BUSINESS_ID/);
  });

  it("does not require STOREFRONT_BUSINESS_ID in mock mode", () => {
    expect(parseServerEnv({ DATA_SOURCE: "mock" }).STOREFRONT_BUSINESS_ID).toBeUndefined();
  });

  it("rejects DATA_SOURCE=mock in production", () => {
    expect(() => parseServerEnv({ DATA_SOURCE: "mock", NODE_ENV: "production" })).toThrow(
      /DATA_SOURCE cannot be 'mock' in production/,
    );
  });

  it("rejects default mock in production when DATA_SOURCE is omitted", () => {
    expect(() => parseServerEnv({ NODE_ENV: "production" })).toThrow(
      /DATA_SOURCE cannot be 'mock' in production/,
    );
  });

  it("rejects invalid DATA_SOURCE values", () => {
    expect(() => parseServerEnv({ DATA_SOURCE: "redis" as never })).toThrow(
      /Invalid server environment variables/,
    );
  });

  it("accepts valid APP_ENV values and optional ALLOWED_MANAGER_EMAILS, DEV_BUSINESS_SLUG, SUPABASE_SERVICE_ROLE_KEY", () => {
    const env = parseServerEnv({
      DATA_SOURCE: "supabase",
      NODE_ENV: "production",
      APP_ENV: "staging",
      ALLOWED_MANAGER_EMAILS: "dev@example.com",
      DEV_BUSINESS_SLUG: "custom-shop",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-secret-token",
      STOREFRONT_BUSINESS_ID: BUSINESS_ID,
    });
    expect(env.APP_ENV).toBe("staging");
    expect(env.ALLOWED_MANAGER_EMAILS).toBe("dev@example.com");
    expect(env.DEV_BUSINESS_SLUG).toBe("custom-shop");
    expect(env.SUPABASE_SERVICE_ROLE_KEY).toBe("service-role-secret-token");
  });

  it("rejects invalid APP_ENV values", () => {
    expect(() =>
      parseServerEnv({
        DATA_SOURCE: "mock",
        NODE_ENV: "development",
        APP_ENV: "invalid-env" as never,
      }),
    ).toThrow(/Invalid server environment variables/);
  });

  it("accepts valid Vercel system environment variables", () => {
    for (const vercelEnv of ["production", "preview", "development"] as const) {
      const env = parseServerEnv({
        DATA_SOURCE: "supabase",
        NODE_ENV: "production",
        STOREFRONT_BUSINESS_ID: BUSINESS_ID,
        VERCEL_ENV: vercelEnv,
        VERCEL_URL: "foodbiz-pwa-abc123-team.vercel.app",
        VERCEL_BRANCH_URL: "foodbiz-pwa-git-staging-team.vercel.app",
        VERCEL_GIT_COMMIT_SHA: "abc1234def5678",
      });
      expect(env.VERCEL_ENV).toBe(vercelEnv);
      expect(env.VERCEL_URL).toBe("foodbiz-pwa-abc123-team.vercel.app");
      expect(env.VERCEL_BRANCH_URL).toBe("foodbiz-pwa-git-staging-team.vercel.app");
      expect(env.VERCEL_GIT_COMMIT_SHA).toBe("abc1234def5678");
    }
  });

  it("treats omitted or blank Vercel system variables as undefined", () => {
    const omitted = parseServerEnv({ DATA_SOURCE: "mock", NODE_ENV: "development" });
    expect(omitted.VERCEL_ENV).toBeUndefined();
    expect(omitted.VERCEL_URL).toBeUndefined();
    expect(omitted.VERCEL_BRANCH_URL).toBeUndefined();
    expect(omitted.VERCEL_GIT_COMMIT_SHA).toBeUndefined();

    const blank = parseServerEnv({
      DATA_SOURCE: "mock",
      NODE_ENV: "development",
      VERCEL_ENV: "   ",
      VERCEL_URL: "",
      VERCEL_BRANCH_URL: "  ",
      VERCEL_GIT_COMMIT_SHA: "   ",
    });
    expect(blank.VERCEL_ENV).toBeUndefined();
    expect(blank.VERCEL_URL).toBeUndefined();
    expect(blank.VERCEL_BRANCH_URL).toBeUndefined();
    expect(blank.VERCEL_GIT_COMMIT_SHA).toBeUndefined();
  });

  it("rejects invalid VERCEL_ENV values", () => {
    expect(() =>
      parseServerEnv({
        DATA_SOURCE: "supabase",
        NODE_ENV: "production",
        STOREFRONT_BUSINESS_ID: BUSINESS_ID,
        VERCEL_ENV: "staging" as never,
      }),
    ).toThrow(/VERCEL_ENV/);
  });

  it("defaults BETA_MODE to false and parses true/1/false/0/blank strings", () => {
    expect(parseServerEnv({ DATA_SOURCE: "mock" }).BETA_MODE).toBe(false);
    expect(parseServerEnv({ DATA_SOURCE: "mock", BETA_MODE: "" }).BETA_MODE).toBe(false);
    expect(parseServerEnv({ DATA_SOURCE: "mock", BETA_MODE: "false" }).BETA_MODE).toBe(false);
    expect(parseServerEnv({ DATA_SOURCE: "mock", BETA_MODE: "0" }).BETA_MODE).toBe(false);
    expect(parseServerEnv({ DATA_SOURCE: "mock", BETA_MODE: "true" }).BETA_MODE).toBe(true);
    expect(parseServerEnv({ DATA_SOURCE: "mock", BETA_MODE: " TRUE " }).BETA_MODE).toBe(true);
    expect(parseServerEnv({ DATA_SOURCE: "mock", BETA_MODE: "1" }).BETA_MODE).toBe(true);
  });

  it("rejects invalid BETA_MODE values", () => {
    expect(() => parseServerEnv({ DATA_SOURCE: "mock", BETA_MODE: "maybe" })).toThrow(/BETA_MODE/);
  });

  it("treats RESEND_API_KEY as optional server-only and normalizes blanks to undefined", () => {
    expect(parseServerEnv({ DATA_SOURCE: "mock" }).RESEND_API_KEY).toBeUndefined();
    expect(
      parseServerEnv({ DATA_SOURCE: "mock", RESEND_API_KEY: "" }).RESEND_API_KEY,
    ).toBeUndefined();
    expect(
      parseServerEnv({ DATA_SOURCE: "mock", RESEND_API_KEY: "   " }).RESEND_API_KEY,
    ).toBeUndefined();
    expect(
      parseServerEnv({ DATA_SOURCE: "mock", RESEND_API_KEY: "  resend-test-key  " }).RESEND_API_KEY,
    ).toBe("resend-test-key");
  });

  it("treats SENTRY_ENVIRONMENT, SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT as optional server/build vars", () => {
    const omitted = parseServerEnv({ DATA_SOURCE: "mock" });
    expect(omitted.SENTRY_ENVIRONMENT).toBeUndefined();
    expect(omitted.SENTRY_AUTH_TOKEN).toBeUndefined();
    expect(omitted.SENTRY_ORG).toBeUndefined();
    expect(omitted.SENTRY_PROJECT).toBeUndefined();

    const blank = parseServerEnv({
      DATA_SOURCE: "mock",
      SENTRY_ENVIRONMENT: "  ",
      SENTRY_AUTH_TOKEN: "",
      SENTRY_ORG: "   ",
      SENTRY_PROJECT: "",
    });
    expect(blank.SENTRY_ENVIRONMENT).toBeUndefined();
    expect(blank.SENTRY_AUTH_TOKEN).toBeUndefined();
    expect(blank.SENTRY_ORG).toBeUndefined();
    expect(blank.SENTRY_PROJECT).toBeUndefined();

    const set = parseServerEnv({
      DATA_SOURCE: "mock",
      SENTRY_ENVIRONMENT: " staging ",
      SENTRY_AUTH_TOKEN: " sntrys_test_token ",
      SENTRY_ORG: " foodbiz ",
      SENTRY_PROJECT: " foodbiz-pwa ",
    });
    expect(set.SENTRY_ENVIRONMENT).toBe("staging");
    expect(set.SENTRY_AUTH_TOKEN).toBe("sntrys_test_token");
    expect(set.SENTRY_ORG).toBe("foodbiz");
    expect(set.SENTRY_PROJECT).toBe("foodbiz-pwa");
  });

  it("reads from process.env via getServerEnv", () => {
    vi.stubEnv("DATA_SOURCE", "mock");
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("APP_ENV", "test");
    vi.stubEnv("ALLOWED_MANAGER_EMAILS", "qa@example.com");
    vi.stubEnv("DEV_BUSINESS_SLUG", "les-saveurs-du-continent");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb-service-secret");
    vi.stubEnv("RESEND_API_KEY", "resend-test-key");
    vi.stubEnv("BETA_MODE", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_URL", "foodbiz-pwa-abc-team.vercel.app");
    vi.stubEnv("VERCEL_BRANCH_URL", "foodbiz-pwa-git-feat-team.vercel.app");
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "deadbeef1234");
    vi.stubEnv("SENTRY_ENVIRONMENT", "preview");
    vi.stubEnv("SENTRY_AUTH_TOKEN", "sntrys_test_token");
    vi.stubEnv("SENTRY_ORG", "foodbiz");
    vi.stubEnv("SENTRY_PROJECT", "foodbiz-pwa");
    try {
      const env = getServerEnv();
      expect(env.DATA_SOURCE).toBe("mock");
      expect(env.APP_ENV).toBe("test");
      expect(env.ALLOWED_MANAGER_EMAILS).toBe("qa@example.com");
      expect(env.DEV_BUSINESS_SLUG).toBe("les-saveurs-du-continent");
      expect(env.SUPABASE_SERVICE_ROLE_KEY).toBe("sb-service-secret");
      expect(env.RESEND_API_KEY).toBe("resend-test-key");
      expect(env.BETA_MODE).toBe(true);
      expect(env.VERCEL_ENV).toBe("preview");
      expect(env.VERCEL_URL).toBe("foodbiz-pwa-abc-team.vercel.app");
      expect(env.VERCEL_BRANCH_URL).toBe("foodbiz-pwa-git-feat-team.vercel.app");
      expect(env.VERCEL_GIT_COMMIT_SHA).toBe("deadbeef1234");
      expect(env.SENTRY_ENVIRONMENT).toBe("preview");
      expect(env.SENTRY_AUTH_TOKEN).toBe("sntrys_test_token");
      expect(env.SENTRY_ORG).toBe("foodbiz");
      expect(env.SENTRY_PROJECT).toBe("foodbiz-pwa");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
