import { afterEach, describe, expect, it, vi } from "vitest";
import { isProductAnalyticsEnabled } from "../analytics";

describe("isProductAnalyticsEnabled (#110)", () => {
  const originalAppEnv = process.env.APP_ENV;

  afterEach(() => {
    vi.unstubAllEnvs();
    if (originalAppEnv === undefined) {
      delete process.env.APP_ENV;
    } else {
      process.env.APP_ENV = originalAppEnv;
    }
  });

  it("is disabled by default in development, test, and when E2E_TEST_HOOKS=1", () => {
    delete process.env.APP_ENV;
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("E2E_TEST_HOOKS", "");
    vi.stubEnv("ANALYTICS_ENABLED", "");
    expect(isProductAnalyticsEnabled()).toBe(false);

    vi.stubEnv("NODE_ENV", "test");
    expect(isProductAnalyticsEnabled()).toBe(false);

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATA_SOURCE", "supabase");
    vi.stubEnv("STOREFRONT_BUSINESS_ID", "11111111-1111-4111-8111-111111111111");
    vi.stubEnv("E2E_TEST_HOOKS", "1");
    expect(isProductAnalyticsEnabled()).toBe(false);

    vi.stubEnv("E2E_TEST_HOOKS", "");
    vi.stubEnv("APP_ENV", "development");
    expect(isProductAnalyticsEnabled()).toBe(false);
  });

  it("is enabled by default in staging and production when E2E hooks are off", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATA_SOURCE", "supabase");
    vi.stubEnv("STOREFRONT_BUSINESS_ID", "11111111-1111-4111-8111-111111111111");
    vi.stubEnv("E2E_TEST_HOOKS", "");
    vi.stubEnv("ANALYTICS_ENABLED", "");

    vi.stubEnv("APP_ENV", "staging");
    expect(isProductAnalyticsEnabled()).toBe(true);

    vi.stubEnv("APP_ENV", "production");
    expect(isProductAnalyticsEnabled()).toBe(true);
  });

  it("honours explicit ANALYTICS_ENABLED override in any environment", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("E2E_TEST_HOOKS", "1");
    vi.stubEnv("ANALYTICS_ENABLED", "true");
    expect(isProductAnalyticsEnabled()).toBe(true);

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("DATA_SOURCE", "supabase");
    vi.stubEnv("STOREFRONT_BUSINESS_ID", "11111111-1111-4111-8111-111111111111");
    vi.stubEnv("E2E_TEST_HOOKS", "");
    vi.stubEnv("ANALYTICS_ENABLED", "false");
    expect(isProductAnalyticsEnabled()).toBe(false);
  });
});
