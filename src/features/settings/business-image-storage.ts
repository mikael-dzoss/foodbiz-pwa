import "server-only";
import { getPublicEnv, getServerEnv } from "@/config/env";
import { createClient } from "@/lib/supabase/server";
import { uploadBusinessImage, deleteBusinessImage } from "@/lib/supabase/storage";
import { parseProductImageDataUrl } from "@/domain/product-image";
import {
  buildBusinessImagePath,
  extractBusinessImagePath,
  type BusinessImageKind,
} from "@/domain/business-image";

/** Validates (type, signature, size) and uploads a business image; returns its public URL. */
export async function storeBusinessImage(
  businessId: string,
  kind: BusinessImageKind,
  base64Data: string,
): Promise<string> {
  const parsed = parseProductImageDataUrl(base64Data);
  if (!parsed.ok) throw new Error(parsed.error);
  const path = buildBusinessImagePath(businessId, kind, crypto.randomUUID(), parsed.extension);
  return uploadBusinessImage(await createClient(), path, parsed.bytes, parsed.mimeType);
}

/**
 * Best-effort orphan cleanup: only touches objects on the configured Supabase origin, under the
 * caller's own folder, and matching `kind`'s filename prefix (so removing a cleared/replaced logo
 * can never delete the banner's object, or vice versa). No-op in mock mode.
 */
export async function removeBusinessImage(
  businessId: string,
  kind: BusinessImageKind,
  imageUrl: string | null | undefined,
): Promise<void> {
  if (getServerEnv().DATA_SOURCE !== "supabase") return;
  const path = extractBusinessImagePath(
    imageUrl,
    businessId,
    getPublicEnv().NEXT_PUBLIC_SUPABASE_URL,
    kind,
  );
  if (!path) return;
  try {
    await deleteBusinessImage(await createClient(), path);
  } catch (error) {
    console.warn(`Failed to remove business image (${path}):`, error);
  }
}
