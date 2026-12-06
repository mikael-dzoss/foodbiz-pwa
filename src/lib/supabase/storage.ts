import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { PRODUCT_IMAGES_BUCKET } from "@/domain/product-image";
import { BUSINESS_IMAGES_BUCKET } from "@/domain/business-image";
import { MANAGER_AVATARS_BUCKET } from "@/domain/business";
import { FEEDBACK_SCREENSHOTS_BUCKET, type FeedbackAttachmentMimeType } from "@/domain/feedback";

export { PRODUCT_IMAGES_BUCKET };
export * from "@/domain/product-image";

/**
 * Thin storage helper: uploads binary payload to the product-images bucket
 * and returns the public URL.
 */
export async function uploadProductImage(
  client: SupabaseClient<Database>,
  path: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<string> {
  const { data, error } = await client.storage.from(PRODUCT_IMAGES_BUCKET).upload(path, bytes, {
    contentType,
    upsert: false,
  });

  if (error) {
    throw new Error(`Failed to upload product image: ${error.message}`);
  }

  const { data: publicUrlData } = client.storage
    .from(PRODUCT_IMAGES_BUCKET)
    .getPublicUrl(data?.path ?? path);

  return publicUrlData.publicUrl;
}

/**
 * Thin storage helper: removes an object from the product-images bucket.
 */
export async function deleteProductImage(
  client: SupabaseClient<Database>,
  path: string,
): Promise<void> {
  const { error } = await client.storage.from(PRODUCT_IMAGES_BUCKET).remove([path]);
  if (error) {
    throw new Error(`Failed to delete product image: ${error.message}`);
  }
}

/** Uploads a business image (logo/banner) to the business-images bucket; returns the public URL. */
export async function uploadBusinessImage(
  client: SupabaseClient<Database>,
  path: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<string> {
  const { data, error } = await client.storage.from(BUSINESS_IMAGES_BUCKET).upload(path, bytes, {
    contentType,
    upsert: false,
  });
  if (error) throw new Error(`Failed to upload business image: ${error.message}`);
  return client.storage.from(BUSINESS_IMAGES_BUCKET).getPublicUrl(data?.path ?? path).data
    .publicUrl;
}

/** Removes an object from the business-images bucket. */
export async function deleteBusinessImage(
  client: SupabaseClient<Database>,
  path: string,
): Promise<void> {
  const { error } = await client.storage.from(BUSINESS_IMAGES_BUCKET).remove([path]);
  if (error) throw new Error(`Failed to delete business image: ${error.message}`);
}

/**
 * Uploads a manager profile photo to the private `manager-avatars` bucket and returns
 * the stored object path (`<userId>/<uuid>.<ext>`). Never returns a public URL.
 */
export async function uploadManagerAvatar(
  client: SupabaseClient<Database>,
  path: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<string> {
  const { data, error } = await client.storage.from(MANAGER_AVATARS_BUCKET).upload(path, bytes, {
    contentType,
    upsert: false,
  });
  if (error) throw new Error(`Failed to upload manager avatar: ${error.message}`);
  return data?.path ?? path;
}

/** Removes an object from the private `manager-avatars` bucket. */
export async function removeManagerAvatar(
  client: SupabaseClient<Database>,
  path: string,
): Promise<void> {
  const { error } = await client.storage.from(MANAGER_AVATARS_BUCKET).remove([path]);
  if (error) throw new Error(`Failed to remove manager avatar: ${error.message}`);
}

/**
 * Downloads an object from the private `manager-avatars` bucket under the caller's session client
 * (storage RLS enforces own-folder or shared-business membership). Returns `null` on any failure.
 */
export async function downloadManagerAvatar(
  client: SupabaseClient<Database>,
  path: string,
): Promise<Blob | null> {
  const { data, error } = await client.storage.from(MANAGER_AVATARS_BUCKET).download(path);
  if (error || !data) {
    return null;
  }
  return data;
}

const FEEDBACK_UPLOAD_GENERIC_ERROR = "Failed to upload feedback attachment.";

/**
 * Uploads a beta feedback screenshot (`image/webp` only; downscaled client-side in #515) to the
 * private `feedback-screenshots` bucket under a pre-recorded object path (`<feedbackId>/<n>.webp`).
 * Uses `upsert: false` (write-once; no overwrite/update policy exists), never returns a public URL,
 * and throws a generic message without forwarding raw Storage error text.
 */
export async function uploadFeedbackAttachment(
  client: SupabaseClient<Database>,
  path: string,
  file: Uint8Array | Blob,
  contentType: FeedbackAttachmentMimeType = "image/webp",
): Promise<string> {
  if (contentType !== "image/webp") {
    throw new Error(FEEDBACK_UPLOAD_GENERIC_ERROR);
  }
  const { data, error } = await client.storage
    .from(FEEDBACK_SCREENSHOTS_BUCKET)
    .upload(path, file, {
      contentType: "image/webp",
      upsert: false,
    });
  if (error) {
    throw new Error(FEEDBACK_UPLOAD_GENERIC_ERROR);
  }
  return data?.path ?? path;
}
