import { describe, expect, it } from "vitest";
import {
  buildBusinessImagePath,
  businessImageKindSchema,
  extractBusinessImagePath,
} from "../business-image";

const BIZ = "10000000-0000-0000-0000-000000000001";
const OTHER = "20000000-0000-0000-0000-000000000002";

describe("business image paths", () => {
  it("builds <business>/<kind>-<id>.<ext>", () => {
    expect(buildBusinessImagePath(BIZ, "logo", "abc", "webp")).toBe(`${BIZ}/logo-abc.webp`);
    expect(buildBusinessImagePath(BIZ, "banner", "abc", "jpg")).toBe(`${BIZ}/banner-abc.jpg`);
  });

  it("accepts only known kinds", () => {
    expect(businessImageKindSchema.safeParse("logo").success).toBe(true);
    expect(businessImageKindSchema.safeParse("icon").success).toBe(false);
  });

  it("extracts the path of an own-business public URL", () => {
    const url = `http://127.0.0.1:54321/storage/v1/object/public/business-images/${BIZ}/logo-a.webp`;
    expect(extractBusinessImagePath(url, BIZ)).toBe(`${BIZ}/logo-a.webp`);
  });

  it.each([
    ["another business", `/storage/v1/object/public/business-images/${OTHER}/logo-a.webp`],
    ["another bucket", `/storage/v1/object/public/product-images/${BIZ}/logo-a.webp`],
    ["a traversal", `/business-images/${BIZ}/..%2Fx.webp`],
    ["a nested path", `/business-images/${BIZ}/a/b.webp`],
    ["a data URL", "data:image/png;base64,AAAA"],
    ["empty", ""],
  ])("returns null for %s", (_label, url) => {
    expect(extractBusinessImagePath(url, BIZ)).toBeNull();
  });

  it("returns null for null or undefined", () => {
    expect(extractBusinessImagePath(null, BIZ)).toBeNull();
    expect(extractBusinessImagePath(undefined, BIZ)).toBeNull();
  });
});
