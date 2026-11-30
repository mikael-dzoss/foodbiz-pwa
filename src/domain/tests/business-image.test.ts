import { describe, expect, it } from "vitest";
import {
  buildBusinessImagePath,
  businessImageKindSchema,
  extractBusinessImagePath,
  isOwnBusinessImageUrl,
  sanitizeBusinessBannerUrl,
  sanitizeBusinessLogoUrl,
} from "../business-image";

const BIZ = "10000000-0000-0000-0000-000000000001";
const OTHER = "20000000-0000-0000-0000-000000000002";
const BASE = "http://127.0.0.1:54321";
const PROD_BASE = "https://abc123.supabase.co";

describe("business image paths", () => {
  it("builds <business>/<kind>-<id>.<ext>", () => {
    expect(buildBusinessImagePath(BIZ, "logo", "abc", "webp")).toBe(`${BIZ}/logo-abc.webp`);
    expect(buildBusinessImagePath(BIZ, "banner", "abc", "jpg")).toBe(`${BIZ}/banner-abc.jpg`);
  });

  it("accepts only known kinds", () => {
    expect(businessImageKindSchema.safeParse("logo").success).toBe(true);
    expect(businessImageKindSchema.safeParse("icon").success).toBe(false);
  });

  it("extracts the path and validates an own-business public URL", () => {
    const localUrl = `${BASE}/storage/v1/object/public/business-images/${BIZ}/logo-a.webp`;
    expect(extractBusinessImagePath(localUrl, BIZ, BASE)).toBe(`${BIZ}/logo-a.webp`);
    expect(isOwnBusinessImageUrl(localUrl, BIZ, BASE)).toBe(true);

    const prodUrl = `${PROD_BASE}/storage/v1/object/public/business-images/${BIZ}/logo-123.png`;
    expect(extractBusinessImagePath(prodUrl, BIZ, `${PROD_BASE}/`)).toBe(`${BIZ}/logo-123.png`);
    expect(isOwnBusinessImageUrl(prodUrl, BIZ, `${PROD_BASE}/`)).toBe(true);
  });

  it.each([
    ["foreign origin", `https://evil.com/storage/v1/object/public/business-images/${BIZ}/logo.png`],
    [
      "origin suffix spoof",
      `${BASE}.evil.com/storage/v1/object/public/business-images/${BIZ}/logo.png`,
    ],
    [
      "scheme mismatch",
      `https://127.0.0.1:54321/storage/v1/object/public/business-images/${BIZ}/logo.png`,
    ],
    ["another business", `${BASE}/storage/v1/object/public/business-images/${OTHER}/logo-a.webp`],
    ["another bucket", `${BASE}/storage/v1/object/public/product-images/${BIZ}/logo-a.webp`],
    ["wrong storage prefix", `${BASE}/business-images/${BIZ}/logo-a.webp`],
    ["relative path", `/storage/v1/object/public/business-images/${BIZ}/logo-a.webp`],
    [
      "protocol-relative URL",
      `//127.0.0.1:54321/storage/v1/object/public/business-images/${BIZ}/logo-a.webp`,
    ],
    ["path traversal out", `${BASE}/storage/v1/object/public/business-images/${BIZ}/../x.webp`],
    [
      "path traversal into own folder",
      `${BASE}/storage/v1/object/public/business-images/${OTHER}/../${BIZ}/logo-a.webp`,
    ],
    [
      "encoded traversal %2e%2e",
      `${BASE}/storage/v1/object/public/business-images/${BIZ}/%2e%2e/x.webp`,
    ],
    ["encoded slash ..%2f", `${BASE}/storage/v1/object/public/business-images/${BIZ}/..%2fx.webp`],
    ["dot filename", `${BASE}/storage/v1/object/public/business-images/${BIZ}/.`],
    ["double dot filename", `${BASE}/storage/v1/object/public/business-images/${BIZ}/..`],
    ["nested path", `${BASE}/storage/v1/object/public/business-images/${BIZ}/a/b.webp`],
    ["query string", `${BASE}/storage/v1/object/public/business-images/${BIZ}/logo.webp?t=1`],
    ["empty query string", `${BASE}/storage/v1/object/public/business-images/${BIZ}/logo.webp?`],
    ["fragment", `${BASE}/storage/v1/object/public/business-images/${BIZ}/logo.webp#x`],
    ["empty fragment", `${BASE}/storage/v1/object/public/business-images/${BIZ}/logo.webp#`],
    [
      "credentials in URL",
      `http://user:pass@127.0.0.1:54321/storage/v1/object/public/business-images/${BIZ}/logo.webp`,
    ],
    ["javascript URL", "javascript:alert(1)"],
    ["data URL", "data:image/png;base64,AAAA"],
    ["empty string", ""],
  ])("rejects %s", (_label, url) => {
    expect(extractBusinessImagePath(url, BIZ, BASE)).toBeNull();
    expect(isOwnBusinessImageUrl(url, BIZ, BASE)).toBe(false);
  });

  it("rejects null, undefined, or missing/invalid publicBaseUrl", () => {
    const url = `${BASE}/storage/v1/object/public/business-images/${BIZ}/logo-a.webp`;
    expect(extractBusinessImagePath(null, BIZ, BASE)).toBeNull();
    expect(extractBusinessImagePath(undefined, BIZ, BASE)).toBeNull();
    expect(isOwnBusinessImageUrl(null, BIZ, BASE)).toBe(false);
    expect(isOwnBusinessImageUrl(undefined, BIZ, BASE)).toBe(false);
    expect(isOwnBusinessImageUrl(url, BIZ, "")).toBe(false);
    expect(isOwnBusinessImageUrl(url, BIZ, null)).toBe(false);
    expect(isOwnBusinessImageUrl(url, BIZ, "not-a-url")).toBe(false);
  });

  it("rejects a URL whose filename prefix doesn't match the requested kind", () => {
    const logoUrl = `${BASE}/storage/v1/object/public/business-images/${BIZ}/logo-a.webp`;
    const bannerUrl = `${BASE}/storage/v1/object/public/business-images/${BIZ}/banner-a.webp`;

    expect(extractBusinessImagePath(logoUrl, BIZ, BASE, "logo")).toBe(`${BIZ}/logo-a.webp`);
    expect(extractBusinessImagePath(logoUrl, BIZ, BASE, "banner")).toBeNull();
    expect(extractBusinessImagePath(bannerUrl, BIZ, BASE, "banner")).toBe(`${BIZ}/banner-a.webp`);
    expect(extractBusinessImagePath(bannerUrl, BIZ, BASE, "logo")).toBeNull();
    expect(isOwnBusinessImageUrl(logoUrl, BIZ, BASE, "banner")).toBe(false);
    expect(isOwnBusinessImageUrl(bannerUrl, BIZ, BASE, "logo")).toBe(false);
  });

  it("sanitizes business logo URLs consistently for render and write boundaries", () => {
    const ownUrl = `${BASE}/storage/v1/object/public/business-images/${BIZ}/logo-a.webp`;
    const foreignUrl = `https://evil.com/storage/v1/object/public/business-images/${BIZ}/logo-a.webp`;
    const validPngDataUrl = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64")}`;

    expect(sanitizeBusinessLogoUrl(ownUrl, { businessId: BIZ, publicBaseUrl: BASE })).toBe(ownUrl);
    expect(
      sanitizeBusinessLogoUrl(foreignUrl, { businessId: BIZ, publicBaseUrl: BASE }),
    ).toBeNull();
    expect(
      sanitizeBusinessLogoUrl(validPngDataUrl, {
        businessId: BIZ,
        publicBaseUrl: BASE,
        allowMockDataUrl: false,
      }),
    ).toBeNull();
    expect(
      sanitizeBusinessLogoUrl(validPngDataUrl, {
        businessId: BIZ,
        publicBaseUrl: BASE,
        allowMockDataUrl: true,
      }),
    ).toBe(validPngDataUrl);
    expect(
      sanitizeBusinessLogoUrl("data:image/svg+xml;base64,PHN2Zz4=", {
        businessId: BIZ,
        publicBaseUrl: BASE,
        allowMockDataUrl: true,
      }),
    ).toBeNull();
  });

  it("rejects the other kind's object even within the same business folder", () => {
    const logoUrl = `${BASE}/storage/v1/object/public/business-images/${BIZ}/logo-a.webp`;
    const bannerUrl = `${BASE}/storage/v1/object/public/business-images/${BIZ}/banner-a.webp`;

    expect(sanitizeBusinessLogoUrl(bannerUrl, { businessId: BIZ, publicBaseUrl: BASE })).toBeNull();
    expect(sanitizeBusinessBannerUrl(logoUrl, { businessId: BIZ, publicBaseUrl: BASE })).toBeNull();
    expect(sanitizeBusinessLogoUrl(logoUrl, { businessId: BIZ, publicBaseUrl: BASE })).toBe(
      logoUrl,
    );
    expect(sanitizeBusinessBannerUrl(bannerUrl, { businessId: BIZ, publicBaseUrl: BASE })).toBe(
      bannerUrl,
    );
  });
});
