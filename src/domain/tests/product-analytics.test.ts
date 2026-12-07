import { describe, expect, it } from "vitest";
import {
  detectDeviceClass,
  extractReferrerHost,
  normalizeAnalyticsPath,
  PRODUCT_ANALYTICS,
  recordAnalyticsEventInputSchema,
  recordAnalyticsEventRepoInputSchema,
  shouldSkipAnalyticsForPrivacy,
} from "../product-analytics";

describe("Product Analytics domain (#110)", () => {
  describe("normalizeAnalyticsPath", () => {
    it("strips query strings, hashes, duplicate slashes, and trailing slashes", () => {
      expect(normalizeAnalyticsPath("/en/cart?utm_source=ig#summary")).toBe("/en/cart");
      expect(normalizeAnalyticsPath("/en//info/")).toBe("/en/info");
      expect(normalizeAnalyticsPath("/")).toBe("/");
      expect(normalizeAnalyticsPath("  /fr/checkout?step=2  ")).toBe("/fr/checkout");
    });

    it("strips order tracking tokens across localized and unlocalized paths", () => {
      expect(normalizeAnalyticsPath("/order/secret-token-123")).toBe("/order/[token]");
      expect(normalizeAnalyticsPath("/en/order/deadbeef123456")).toBe("/en/order/[token]");
      expect(normalizeAnalyticsPath("/fr/order/deadbeef123456/confirmed?ok=1")).toBe(
        "/fr/order/[token]/confirmed",
      );
      expect(normalizeAnalyticsPath("/en/order/[token]")).toBe("/en/order/[token]");
    });

    it("strips manager invite tokens while preserving /manage/invite/accept", () => {
      expect(
        normalizeAnalyticsPath(
          "/manage/invite/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        ),
      ).toBe("/manage/invite/[token]");
      expect(normalizeAnalyticsPath("/manage/invite/some-token/extra")).toBe(
        "/manage/invite/[token]/extra",
      );
      expect(normalizeAnalyticsPath("/manage/invite/accept")).toBe("/manage/invite/accept");
      expect(normalizeAnalyticsPath("/manage/invite/accept?from=email")).toBe(
        "/manage/invite/accept",
      );
    });

    it("rejects non-paths, protocol-relative paths, whitespace, control chars, and overlong paths", () => {
      expect(normalizeAnalyticsPath("")).toBeNull();
      expect(normalizeAnalyticsPath("   ")).toBeNull();
      expect(normalizeAnalyticsPath("en/cart")).toBeNull();
      expect(normalizeAnalyticsPath("https://evil.example/en")).toBeNull();
      expect(normalizeAnalyticsPath("//evil.example/en")).toBeNull();
      expect(normalizeAnalyticsPath("/en/with space")).toBeNull();
      expect(normalizeAnalyticsPath("/en/line\nbreak")).toBeNull();
      expect(
        normalizeAnalyticsPath(`/${"a".repeat(PRODUCT_ANALYTICS.PATH_MAX_LENGTH)}`),
      ).toBeNull();
    });
  });

  describe("extractReferrerHost", () => {
    it("extracts lowercased host only from external http(s) URLs", () => {
      expect(extractReferrerHost("https://WWW.Google.COM/search?q=tajine#top")).toBe(
        "www.google.com",
      );
      expect(extractReferrerHost("http://Instagram.com/p/abc")).toBe("instagram.com");
      expect(extractReferrerHost("https://user:pass@Example.com:8443/path")).toBe("example.com");
    });

    it("returns null for empty, invalid, non-http(s), or same-host referrers", () => {
      expect(extractReferrerHost(null)).toBeNull();
      expect(extractReferrerHost("")).toBeNull();
      expect(extractReferrerHost("not a url")).toBeNull();
      expect(extractReferrerHost("javascript:alert(1)")).toBeNull();
      expect(extractReferrerHost("https://[::1]/en")).toBeNull();
      expect(
        extractReferrerHost("https://shop.example.com/en", "shop.example.com:3000"),
      ).toBeNull();
      expect(extractReferrerHost("https://google.com/search", "shop.example.com")).toBe(
        "google.com",
      );
    });
  });

  describe("shouldSkipAnalyticsForPrivacy", () => {
    it("returns true when Do-Not-Track or Global Privacy Control is active", () => {
      expect(shouldSkipAnalyticsForPrivacy({ doNotTrack: "1" })).toBe(true);
      expect(shouldSkipAnalyticsForPrivacy({ doNotTrack: "yes" })).toBe(true);
      expect(shouldSkipAnalyticsForPrivacy({ doNotTrack: "YES" })).toBe(true);
      expect(shouldSkipAnalyticsForPrivacy({ msDoNotTrack: "1" })).toBe(true);
      expect(shouldSkipAnalyticsForPrivacy({ windowDoNotTrack: "1" })).toBe(true);
      expect(shouldSkipAnalyticsForPrivacy({ globalPrivacyControl: true })).toBe(true);
    });

    it("returns false when neither DNT nor GPC is enabled", () => {
      expect(shouldSkipAnalyticsForPrivacy({})).toBe(false);
      expect(
        shouldSkipAnalyticsForPrivacy({
          doNotTrack: "0",
          msDoNotTrack: "0",
          windowDoNotTrack: "unspecified",
          globalPrivacyControl: false,
        }),
      ).toBe(false);
    });
  });

  describe("detectDeviceClass", () => {
    it("classifies coarse mobile vs desktop from viewport width or user agent", () => {
      expect(detectDeviceClass(390)).toBe("mobile");
      expect(detectDeviceClass(767)).toBe("mobile");
      expect(detectDeviceClass(768)).toBe("desktop");
      expect(detectDeviceClass(1280)).toBe("desktop");
      expect(detectDeviceClass(null, "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)")).toBe("mobile");
      expect(detectDeviceClass(null, "Mozilla/5.0 (X11; Linux x86_64)")).toBe("desktop");
      expect(detectDeviceClass(null, null)).toBeNull();
    });
  });

  describe("recordAnalyticsEventInputSchema & recordAnalyticsEventRepoInputSchema", () => {
    it("parses valid page_view and normalizes token paths", () => {
      const parsed = recordAnalyticsEventInputSchema.parse({
        kind: "page_view",
        surface: "storefront",
        path: "/en/order/abc123?foo=bar",
        locale: "en",
        referrerHost: "Google.COM",
        deviceClass: "mobile",
      });

      expect(parsed).toEqual({
        kind: "page_view",
        surface: "storefront",
        path: "/en/order/[token]",
        featureKey: null,
        locale: "en",
        referrerHost: "google.com",
        deviceClass: "mobile",
      });
    });

    it("parses valid feature_interest with registered featureKey", () => {
      const parsed = recordAnalyticsEventRepoInputSchema.parse({
        kind: "feature_interest",
        surface: "manager",
        businessId: "11111111-1111-4111-8111-111111111111",
        path: "/manage/orders",
        featureKey: "orders.export",
        locale: "fr",
      });

      expect(parsed.featureKey).toBe("orders.export");
      expect(parsed.businessId).toBe("11111111-1111-4111-8111-111111111111");
    });

    it("rejects mismatched featureKey or unknown featureKey", () => {
      expect(
        recordAnalyticsEventInputSchema.safeParse({
          kind: "feature_interest",
          surface: "manager",
          path: "/manage/orders",
          featureKey: null,
        }).success,
      ).toBe(false);

      expect(
        recordAnalyticsEventInputSchema.safeParse({
          kind: "page_view",
          surface: "manager",
          path: "/manage/orders",
          featureKey: "orders.export",
        }).success,
      ).toBe(false);

      expect(
        recordAnalyticsEventInputSchema.safeParse({
          kind: "feature_interest",
          surface: "manager",
          path: "/manage/orders",
          featureKey: "unknown.key",
        }).success,
      ).toBe(false);

      expect(
        recordAnalyticsEventInputSchema.safeParse({
          kind: "page_view",
          surface: "storefront",
          path: "/en",
          referrerHost: "user@example.com",
        }).success,
      ).toBe(false);

      expect(
        recordAnalyticsEventInputSchema.safeParse({
          kind: "page_view",
          surface: "storefront",
          path: "/en",
          referrerHost: "example.com:8080",
        }).success,
      ).toBe(false);
    });
  });
});
