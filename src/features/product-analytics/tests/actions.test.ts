import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnalyticsRepoError, PRODUCT_ANALYTICS } from "@/domain/product-analytics";
import { getGlobalRateLimiter } from "@/lib/rate-limiter";
import { getMockRepositories } from "@/lib/repositories/mock";
import { DEMO_BUSINESS_ID } from "@/lib/repositories/mock/fixtures";
import { recordAnalyticsEventAction } from "../actions";

const {
  mockReadClientIp,
  mockGetManagerSession,
  mockCreateClient,
  mockGetRepositories,
  mockLogEvent,
} = vi.hoisted(() => ({
  mockReadClientIp: vi.fn<() => Promise<string | null>>(async () => "203.0.113.10"),
  mockGetManagerSession: vi.fn(),
  mockCreateClient: vi.fn(),
  mockGetRepositories: vi.fn(),
  mockLogEvent: vi.fn(),
}));

vi.mock("@/lib/request/client-ip", () => ({
  readClientIp: () => mockReadClientIp(),
}));

vi.mock("@/lib/auth", () => ({
  getManagerSession: () => mockGetManagerSession(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => mockCreateClient(),
}));

vi.mock("@/lib/log", () => ({
  logEvent: (...args: unknown[]) => mockLogEvent(...args),
}));

vi.mock("@/lib/repositories", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/repositories")>();
  return {
    ...actual,
    getRepositories: (...args: unknown[]) => mockGetRepositories(...args),
  };
});

describe("recordAnalyticsEventAction (#110)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("ANALYTICS_ENABLED", "true");
    vi.stubEnv("DATA_SOURCE", "mock");
    getGlobalRateLimiter().reset();
    getMockRepositories().reset();

    mockReadClientIp.mockResolvedValue("203.0.113.10");
    mockGetManagerSession.mockResolvedValue({
      user: {
        id: "00000000-0000-4000-8000-000000000002",
        email: "manager@example.com",
        name: "Manager",
        role: "manager",
        businessId: DEMO_BUSINESS_ID,
      },
      business: {
        id: DEMO_BUSINESS_ID,
        name: "Demo Shop",
        slug: "demo-shop",
        currency: "EUR",
      },
      expiresAt: "2099-01-01T00:00:00.000Z",
      loginSessionKey: "session-1",
    });
    mockCreateClient.mockResolvedValue({});
    mockGetRepositories.mockImplementation(() => getMockRepositories());
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("rejects invalid payloads with VALIDATION without hitting the repository", async () => {
    const missingKey = await recordAnalyticsEventAction({
      kind: "feature_interest",
      surface: "manager",
      path: "/manage/orders",
    });
    expect(missingKey).toMatchObject({ ok: false, code: "VALIDATION" });

    const badPath = await recordAnalyticsEventAction({
      kind: "page_view",
      surface: "storefront",
      path: "https://evil.example/en",
    });
    expect(badPath).toMatchObject({ ok: false, code: "VALIDATION" });

    expect(getMockRepositories().listAnalyticsEvents()).toEqual([]);
  });

  it("skips recording cleanly when analytics is disabled", async () => {
    vi.stubEnv("ANALYTICS_ENABLED", "false");

    const res = await recordAnalyticsEventAction({
      kind: "page_view",
      surface: "storefront",
      path: "/en/cart",
    });

    expect(res).toEqual({ ok: true, data: { recorded: false } });
    expect(getMockRepositories().listAnalyticsEvents()).toEqual([]);
  });

  it("records storefront page_view and strips capability tokens server-side", async () => {
    const res = await recordAnalyticsEventAction({
      kind: "page_view",
      surface: "storefront",
      path: "/en/order/deadbeef12345?phone=0600000000#top",
      locale: "en",
      referrerHost: "Google.COM",
      deviceClass: "mobile",
    });

    expect(res).toEqual({ ok: true, data: { recorded: true } });
    const events = getMockRepositories().listAnalyticsEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: "page_view",
      surface: "storefront",
      businessId: DEMO_BUSINESS_ID,
      path: "/en/order/[token]",
      featureKey: null,
      locale: "en",
      referrerHost: "google.com",
      deviceClass: "mobile",
    });
  });

  it("derives manager businessId from session when signed in and null when signed out", async () => {
    const signedInRes = await recordAnalyticsEventAction({
      kind: "feature_interest",
      surface: "manager",
      path: "/manage/orders",
      featureKey: "orders.export",
      locale: "fr",
    });
    expect(signedInRes).toEqual({ ok: true, data: { recorded: true } });

    mockGetManagerSession.mockResolvedValueOnce(null);
    const loginRes = await recordAnalyticsEventAction({
      kind: "page_view",
      surface: "manager",
      path: "/manage/invite/0123456789abcdef",
      locale: "fr",
    });
    expect(loginRes).toEqual({ ok: true, data: { recorded: true } });

    const events = getMockRepositories().listAnalyticsEvents();
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      businessId: DEMO_BUSINESS_ID,
      featureKey: "orders.export",
    });
    expect(events[1]).toMatchObject({
      businessId: null,
      path: "/manage/invite/[token]",
    });
  });

  it("enforces per-IP rate limit and skips limiter when IP is unknown", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});

    for (let i = 0; i < PRODUCT_ANALYTICS.RATE_LIMIT_IP_MAX_PER_MINUTE; i += 1) {
      const okRes = await recordAnalyticsEventAction({
        kind: "page_view",
        surface: "storefront",
        path: "/en",
      });
      expect(okRes).toEqual({ ok: true, data: { recorded: true } });
    }

    const limitedRes = await recordAnalyticsEventAction({
      kind: "page_view",
      surface: "storefront",
      path: "/en",
    });
    expect(limitedRes).toMatchObject({ ok: false, code: "RATE_LIMITED" });

    // Unknown IP skips the in-memory limiter
    mockReadClientIp.mockResolvedValue(null);
    const unknownIpRes = await recordAnalyticsEventAction({
      kind: "page_view",
      surface: "storefront",
      path: "/en",
    });
    expect(unknownIpRes).toEqual({ ok: true, data: { recorded: true } });
  });

  it("fails silently and logs without PII when repository throws", async () => {
    mockGetRepositories.mockReturnValue({
      analytics: {
        recordEvent: vi.fn().mockRejectedValue(new AnalyticsRepoError("DB down", "INTERNAL_ERROR")),
      },
    });

    const res = await recordAnalyticsEventAction({
      kind: "page_view",
      surface: "storefront",
      path: "/en/order/secret-token",
      referrerHost: "google.com",
    });

    expect(res).toEqual({ ok: true, data: { recorded: false } });
    expect(mockLogEvent).toHaveBeenCalledWith("warn", "analytics_record_failed", {
      kind: "page_view",
      surface: "storefront",
      code: "INTERNAL_ERROR",
      errorName: "AnalyticsRepoError",
    });
  });
});
