#!/usr/bin/env node
// One-off: upload generated product images (temp/images) to a Supabase project and set products.image_url.
// Usage (from the repo root):  SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/stage-product-images.mjs [--dry-run] [--dir temp/images]
// Reads the key from the shell environment only, never from a file, and never prints it. Re-runs skip products that already have an image.
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const BUCKET = "product-images";
export const MAX_BYTES = 5 * 1024 * 1024;

export function isWebp(bytes) {
  const tag = (from, to) => Buffer.from(bytes.subarray(from, to)).toString("latin1");
  return bytes.length >= 12 && tag(0, 4) === "RIFF" && tag(8, 12) === "WEBP";
}

export function parseManifest(json) {
  const items = json?.items;
  if (!Array.isArray(items) || items.length === 0) throw new Error("manifest.json has no items");
  return items.map((item) => {
    if (
      !/^[0-9a-f-]{36}$/i.test(item?.productId ?? "") ||
      !/^[\w.-]+\.webp$/.test(item?.file ?? "")
    ) {
      throw new Error(`Invalid manifest item: ${JSON.stringify(item)}`);
    }
    return { productId: item.productId, file: item.file };
  });
}

export function objectPath(businessId, id = randomUUID()) {
  return `${businessId}/${id}.webp`;
}

export function publicUrl(baseUrl, path) {
  return `${baseUrl}/storage/v1/object/public/${BUCKET}/${path}`;
}

export async function run({
  env,
  argv,
  fetchImpl = fetch,
  readFileImpl = readFile,
  log = console.log,
}) {
  const baseUrl = (env.SUPABASE_URL ?? "").replace(/\/+$/, "");
  const key = env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const dryRun = argv.includes("--dry-run");
  const dirIndex = argv.indexOf("--dir");
  const dir = dirIndex >= 0 ? argv[dirIndex + 1] : "temp/images";
  if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(baseUrl))
    throw new Error("SUPABASE_URL must be https://<project-ref>.supabase.co");
  if (!dryRun && !key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");
  const headers = { apikey: key, Authorization: `Bearer ${key}` };

  const items = parseManifest(JSON.parse(await readFileImpl(join(dir, "manifest.json"), "utf8")));
  const idList = items.map((item) => item.productId).join(",");
  const res = await fetchImpl(
    `${baseUrl}/rest/v1/products?select=id,business_id,image_url&id=in.(${idList})`,
    { headers },
  );
  if (!res.ok) throw new Error(`Reading products failed: HTTP ${res.status}`);
  const rows = new Map((await res.json()).map((row) => [row.id, row]));

  const counts = { uploaded: 0, skipped: 0 };
  for (const item of items) {
    const row = rows.get(item.productId);
    if (!row) throw new Error(`Product ${item.productId} not found`);
    if (row.image_url) {
      counts.skipped += 1;
      log(`skip   ${item.file} (already has an image)`);
      continue;
    }
    const bytes = new Uint8Array(await readFileImpl(join(dir, item.file)));
    if (!isWebp(bytes)) throw new Error(`${item.file} is not a WebP file`);
    if (bytes.length > MAX_BYTES) throw new Error(`${item.file} exceeds 5 MB`);
    const path = objectPath(row.business_id);
    if (dryRun) {
      log(`would  ${item.file} -> ${path}`);
      counts.uploaded += 1;
      continue;
    }
    const up = await fetchImpl(`${baseUrl}/storage/v1/object/${BUCKET}/${path}`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "image/webp", "Cache-Control": "max-age=3600" },
      body: bytes,
    });
    if (!up.ok) throw new Error(`Upload of ${item.file} failed: HTTP ${up.status}`);
    const patch = await fetchImpl(`${baseUrl}/rest/v1/products?id=eq.${item.productId}`, {
      method: "PATCH",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ image_url: publicUrl(baseUrl, path) }),
    });
    if (!patch.ok)
      throw new Error(`Updating product for ${item.file} failed: HTTP ${patch.status}`);
    counts.uploaded += 1;
    log(`done   ${item.file} -> ${path}`);
  }
  log(
    `${dryRun ? "dry run: " : ""}${counts.uploaded} ${dryRun ? "to upload" : "uploaded"}, ${counts.skipped} skipped`,
  );
  return counts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run({ env: process.env, argv: process.argv.slice(2) }).catch((error) => {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  });
}
