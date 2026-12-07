import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AnalyticsRepoError, PRODUCT_ANALYTICS } from "@/domain/product-analytics";
import type { Database } from "@/lib/supabase/database.types";
import { createMockRepositories, DEMO_BUSINESS_ID } from "../mock";
import { createSupabaseRepositories } from "../supabase";

const EVENT_ID = "ae111111-1111-4111-8111-111111111111";
const UNKNOWN_BUSINESS_ID = "ab000000-0000-4000-8000-999999999999";

function makeBizId(index: number): string {
  return `ab000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

describe("AnalyticsRepository (#110)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("mock adapter", () => {
    it("records normalized page_view and feature_interest events in memory", async () => {
      const repos = createMockRepositories();

      const pv = await repos.analytics.recordEvent({
        kind: "page_view",
        surface: "storefront",
        businessId: DEMO_BUSINESS_ID,
        path: "/en/order/secret123?utm_source=ig#top",
        locale: "en",
        referrerHost: "Google.COM",
        deviceClass: "mobile",
      });
      expect(pv.eventId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

      const fi = await repos.analytics.recordEvent({
        kind: "feature_interest",
        surface: "manager",
        businessId: null,
        path: "/manage/orders",
        featureKey: "orders.export",
        locale: "fr",
        deviceClass: "desktop",
      });

      const stored = repos.listAnalyticsEvents();
      expect(stored).toHaveLength(2);
      expect(stored[0]).toMatchObject({
        id: pv.eventId,
        kind: "page_view",
        surface: "storefront",
        businessId: DEMO_BUSINESS_ID,
        path: "/en/order/[token]",
        featureKey: null,
        locale: "en",
        referrerHost: "google.com",
        deviceClass: "mobile",
      });
      expect(stored[1]).toMatchObject({
        id: fi.eventId,
        kind: "feature_interest",
        surface: "manager",
        businessId: null,
        path: "/manage/orders",
        featureKey: "orders.export",
        locale: "fr",
        referrerHost: null,
        deviceClass: "desktop",
      });

      // Cloned output keeps internal store immutable
      stored.pop();
      expect(repos.listAnalyticsEvents()).toHaveLength(2);

      repos.reset();
      expect(repos.listAnalyticsEvents()).toEqual([]);
    });

    it("rejects invalid payloads and unknown businesses with typed AnalyticsRepoError", async () => {
      const repos = createMockRepositories();

      await expect(
        repos.analytics.recordEvent({
          kind: "feature_interest",
          surface: "manager",
          path: "/manage/orders",
          featureKey: null,
        }),
      ).rejects.toMatchObject({ name: "AnalyticsRepoError", code: "ANALYTICS_INVALID" });

      await expect(
        repos.analytics.recordEvent({
          kind: "page_view",
          surface: "storefront",
          businessId: UNKNOWN_BUSINESS_ID,
          path: "/en",
        }),
      ).rejects.toMatchObject({ name: "AnalyticsRepoError", code: "BUSINESS_NOT_FOUND" });
    });

    it("enforces per-business and global rate limits and resets after window expiry", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-06-01T12:00:00.000Z"));
      const repos = createMockRepositories();

      for (let i = 0; i < PRODUCT_ANALYTICS.RATE_LIMIT_BUSINESS_MAX_PER_10_MIN; i += 1) {
        await repos.analytics.recordEvent({
          kind: "page_view",
          surface: "storefront",
          businessId: DEMO_BUSINESS_ID,
          path: "/en",
        });
      }

      await expect(
        repos.analytics.recordEvent({
          kind: "page_view",
          surface: "storefront",
          businessId: DEMO_BUSINESS_ID,
          path: "/en",
        }),
      ).rejects.toMatchObject({ code: "RATE_LIMITED" });

      // Other business or null businessId is not blocked by Biz A's per-business bucket
      await expect(
        repos.analytics.recordEvent({
          kind: "page_view",
          surface: "manager",
          businessId: null,
          path: "/manage/login",
        }),
      ).resolves.toHaveProperty("eventId");

      // Advance past the 10-minute window
      vi.setSystemTime(new Date(Date.now() + PRODUCT_ANALYTICS.RATE_LIMIT_DB_WINDOW_MS + 1000));
      await expect(
        repos.analytics.recordEvent({
          kind: "page_view",
          surface: "storefront",
          businessId: DEMO_BUSINESS_ID,
          path: "/en",
        }),
      ).resolves.toHaveProperty("eventId");
    });

    it("enforces global rate limit across businesses", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-06-01T13:00:00.000Z"));
      const repos = createMockRepositories();

      // Seed 3 businesses to hit the 1200 global cap without hitting any 600 per-business cap
      const extraBusinesses = [makeBizId(1), makeBizId(2), makeBizId(3)].map((id, idx) => ({
        id,
        name: `Biz ${idx}`,
        slug: `biz-${idx}`,
        currency: "EUR" as const,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      }));
      const baseFixtures = repos.reset;
      expect(baseFixtures).toBeTypeOf("function");
      // Reset with multiple businesses
      const fixtures = {
        business: extraBusinesses[0],
        businesses: extraBusinesses,
        settings: [],
        collectionPoints: [],
        categories: [],
        products: [],
        guests: [],
        orders: [],
        expenses: [],
        members: [],
      };
      // Reset with multiple businesses via null businessId + DEMO_BUSINESS_ID
      // (1999 + 2001 = 4000 global events without hitting the 2000 per-business cap)
      repos.reset();
      for (let i = 0; i < 1999; i += 1) {
        await repos.analytics.recordEvent({
          kind: "page_view",
          surface: "storefront",
          businessId: DEMO_BUSINESS_ID,
          path: "/en",
        });
      }
      for (let i = 0; i < 2001; i += 1) {
        await repos.analytics.recordEvent({
          kind: "page_view",
          surface: "manager",
          businessId: null,
          path: "/manage/login",
        });
      }
      void fixtures;

      await expect(
        repos.analytics.recordEvent({
          kind: "page_view",
          surface: "storefront",
          businessId: DEMO_BUSINESS_ID,
          path: "/en",
        }),
      ).rejects.toMatchObject({ code: "RATE_LIMITED" });
    });
  });

  describe("supabase adapter", () => {
    it("calls record_analytics_event omitting null optional args and returns eventId", async () => {
      const rpc = vi.fn().mockResolvedValue({ data: EVENT_ID, error: null });
      const client = { rpc } as unknown as SupabaseClient<Database>;
      const repos = createSupabaseRepositories(async () => client);

      const res = await repos.analytics.recordEvent({
        kind: "page_view",
        surface: "storefront",
        businessId: DEMO_BUSINESS_ID,
        path: "/en/cart?x=1",
        locale: null,
        referrerHost: "  ",
        deviceClass: null,
      });

      expect(res).toEqual({ eventId: EVENT_ID });
      expect(rpc).toHaveBeenCalledWith("record_analytics_event", {
        p_kind: "page_view",
        p_surface: "storefront",
        p_path: "/en/cart",
        p_business_id: DEMO_BUSINESS_ID,
      });
    });

    it("passes optional fields when provided", async () => {
      const rpc = vi.fn().mockResolvedValue({ data: EVENT_ID, error: null });
      const client = { rpc } as unknown as SupabaseClient<Database>;
      const repos = createSupabaseRepositories(async () => client);

      await repos.analytics.recordEvent({
        kind: "feature_interest",
        surface: "manager",
        businessId: DEMO_BUSINESS_ID,
        path: "/manage/orders",
        featureKey: "orders.export",
        locale: "fr",
        referrerHost: "example.com",
        deviceClass: "desktop",
      });

      expect(rpc).toHaveBeenCalledWith("record_analytics_event", {
        p_kind: "feature_interest",
        p_surface: "manager",
        p_path: "/manage/orders",
        p_business_id: DEMO_BUSINESS_ID,
        p_feature_key: "orders.export",
        p_locale: "fr",
        p_referrer_host: "example.com",
        p_device_class: "desktop",
      });
    });

    it("maps database errors to AnalyticsRepoError and logs safely on unexpected error", async () => {
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      const cases: Array<[{ code?: string; message?: string }, AnalyticsRepoError["code"]]> = [
        [{ code: "P0006", message: "RATE_LIMITED: too many" }, "RATE_LIMITED"],
        [{ code: "42501", message: "ANALYTICS_FORBIDDEN: denied" }, "FORBIDDEN"],
        [{ code: "P0002", message: "ANALYTICS_BUSINESS_NOT_FOUND: unknown" }, "BUSINESS_NOT_FOUND"],
        [{ code: "22023", message: "ANALYTICS_INVALID: bad path" }, "ANALYTICS_INVALID"],
        [{ code: "50000", message: "boom /secret/path" }, "INTERNAL_ERROR"],
      ];

      for (const [dbErr, expectedCode] of cases) {
        const rpc = vi.fn().mockResolvedValue({ data: null, error: dbErr });
        const client = { rpc } as unknown as SupabaseClient<Database>;
        const repos = createSupabaseRepositories(async () => client);

        await expect(
          repos.analytics.recordEvent({
            kind: "page_view",
            surface: "storefront",
            path: "/en",
          }),
        ).rejects.toMatchObject({ name: "AnalyticsRepoError", code: expectedCode });
      }

      expect(consoleError).toHaveBeenCalledWith("record_analytics_event failed", {
        sqlState: "50000",
        reason: "UNKNOWN",
      });
    });
  });
});
