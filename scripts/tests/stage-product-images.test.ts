// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { isWebp, objectPath, parseManifest, publicUrl, run } from "../stage-product-images.mjs";

const BASE = "https://abcdefghijklmnopqrst.supabase.co";
const BIZ = "11111111-1111-4111-8111-111111111111";
const P1 = "33333333-3333-4333-8333-333333333301";
const P2 = "33333333-3333-4333-8333-333333333302";
const webp = Buffer.concat([
  Buffer.from("RIFF"),
  Buffer.from([0, 0, 0, 0]),
  Buffer.from("WEBPVP8 "),
]);
const manifest = JSON.stringify({
  items: [
    { productId: P1, file: "01-a.webp" },
    { productId: P2, file: "02-b.webp" },
  ],
});

function setup(
  rows: Array<{ id: string; business_id: string; image_url: string | null }>,
  file = webp,
) {
  const calls: Array<{ url: string; method: string }> = [];
  const fetchImpl = vi.fn(async (url: string, init?: { method?: string }) => {
    calls.push({ url, method: init?.method ?? "GET" });
    if (url.includes("/rest/v1/products?select"))
      return { ok: true, status: 200, json: async () => rows };
    return { ok: true, status: 200 };
  });
  const readFileImpl = vi.fn(async (path: string) =>
    path.endsWith("manifest.json") ? manifest : file,
  );
  const log = vi.fn();
  return { calls, fetchImpl, readFileImpl, log };
}

type Harness = ReturnType<typeof setup>;
// The injected fakes are partial Response/fetch stand-ins, so loosen the types once here.
const go = (e: Record<string, string>, argv: string[], h: Harness) =>
  run({ env: e, argv, ...(h as unknown as object) });

const env = { SUPABASE_URL: BASE, SUPABASE_SERVICE_ROLE_KEY: "sb_secret_x" };

describe("helpers", () => {
  it("detects WebP magic bytes", () => {
    expect(isWebp(new Uint8Array(webp))).toBe(true);
    expect(isWebp(new Uint8Array([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(false);
    expect(isWebp(new Uint8Array(3))).toBe(false);
  });

  it("validates the manifest", () => {
    expect(parseManifest(JSON.parse(manifest))).toHaveLength(2);
    expect(() => parseManifest({ items: [] })).toThrow("no items");
    expect(() => parseManifest({ items: [{ productId: "x", file: "../a.webp" }] })).toThrow(
      "Invalid manifest item",
    );
  });

  it("builds the app's path scheme and public URL", () => {
    expect(objectPath(BIZ, "abc" as never)).toBe(`${BIZ}/abc.webp`);
    expect(objectPath(BIZ)).toMatch(new RegExp(`^${BIZ}/[0-9a-f-]{36}\\.webp$`));
    expect(publicUrl(BASE, "p/a.webp")).toBe(
      `${BASE}/storage/v1/object/public/product-images/p/a.webp`,
    );
  });
});

describe("run", () => {
  it("uploads then updates each product without an image, skipping the rest", async () => {
    const s = setup([
      { id: P1, business_id: BIZ, image_url: null },
      { id: P2, business_id: BIZ, image_url: "https://x/y.webp" },
    ]);
    const counts = await go(env, [], s);
    expect(counts).toEqual({ uploaded: 1, skipped: 1 });
    expect(s.calls.map((c) => c.method)).toEqual(["GET", "POST", "PATCH"]);
    expect(s.calls[1].url).toMatch(
      new RegExp(`/storage/v1/object/product-images/${BIZ}/[0-9a-f-]{36}\\.webp$`),
    );
    expect(JSON.stringify(s.log.mock.calls)).not.toContain("sb_secret_x");
  });

  it("does not write anything on --dry-run and needs no key", async () => {
    const s = setup([
      { id: P1, business_id: BIZ, image_url: null },
      { id: P2, business_id: BIZ, image_url: null },
    ]);
    const counts = await go({ SUPABASE_URL: BASE }, ["--dry-run", "--dir", "d"], s);
    expect(counts).toEqual({ uploaded: 2, skipped: 0 });
    expect(s.calls.map((c) => c.method)).toEqual(["GET"]);
  });

  it("rejects bad config, files and responses", async () => {
    const rows = [
      { id: P1, business_id: BIZ, image_url: null },
      { id: P2, business_id: BIZ, image_url: null },
    ];
    await expect(go({ ...env, SUPABASE_URL: "http://localhost" }, [], setup(rows))).rejects.toThrow(
      "SUPABASE_URL",
    );
    await expect(go({ SUPABASE_URL: BASE }, [], setup(rows))).rejects.toThrow("SERVICE_ROLE_KEY");
    await expect(go(env, [], setup(rows, Buffer.from("not an image at all")))).rejects.toThrow(
      "not a WebP",
    );
    await expect(go(env, [], setup(rows, Buffer.alloc(5 * 1024 * 1024 + 1)))).rejects.toThrow();
    await expect(go(env, [], setup([rows[0]]))).rejects.toThrow("not found");
    const big = Buffer.concat([webp, Buffer.alloc(5 * 1024 * 1024)]);
    await expect(go(env, [], setup(rows, big))).rejects.toThrow("exceeds 5 MB");
  });

  it("surfaces HTTP failures", async () => {
    const rows = [
      { id: P1, business_id: BIZ, image_url: null },
      { id: P2, business_id: BIZ, image_url: null },
    ];
    for (const failing of ["select", "object", "PATCH"]) {
      const s = setup(rows);
      s.fetchImpl.mockImplementation(async (url: string, init?: { method?: string }) => {
        const isSelect = url.includes("/rest/v1/products?select");
        const fail =
          failing === "select"
            ? isSelect
            : failing === "object"
              ? url.includes("/storage/")
              : init?.method === "PATCH";
        return isSelect && !fail
          ? { ok: true, status: 200, json: async () => rows }
          : { ok: !fail, status: fail ? 500 : 200 };
      });
      await expect(go(env, [], s)).rejects.toThrow("HTTP 500");
    }
  });
});
