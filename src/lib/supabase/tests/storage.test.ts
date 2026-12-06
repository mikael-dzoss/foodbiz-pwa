import { describe, expect, it, vi } from "vitest";
import {
  uploadProductImage,
  deleteProductImage,
  uploadManagerAvatar,
  removeManagerAvatar,
  downloadManagerAvatar,
  uploadFeedbackAttachment,
  PRODUCT_IMAGES_BUCKET,
} from "../storage";
import { MANAGER_AVATARS_BUCKET } from "@/domain/business";
import { FEEDBACK_SCREENSHOTS_BUCKET } from "@/domain/feedback";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../database.types";

describe("Supabase Storage thin client helpers (#123, T4)", () => {
  const businessId = "10000000-0000-0000-0000-000000000001";
  const path = `${businessId}/test-file.webp`;
  const sampleBytes = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]);

  describe("uploadProductImage", () => {
    it("uploads bytes to product-images bucket and returns public URL", async () => {
      const mockUpload = vi.fn().mockResolvedValue({
        data: { path },
        error: null,
      });
      const expectedUrl = `https://example-supabase.co/storage/v1/object/public/${PRODUCT_IMAGES_BUCKET}/${path}`;
      const mockGetPublicUrl = vi.fn().mockReturnValue({
        data: { publicUrl: expectedUrl },
      });

      const mockClient = {
        storage: {
          from: vi.fn().mockReturnValue({
            upload: mockUpload,
            getPublicUrl: mockGetPublicUrl,
          }),
        },
      } as unknown as SupabaseClient<Database>;

      const publicUrl = await uploadProductImage(mockClient, path, sampleBytes, "image/webp");

      expect(mockClient.storage.from).toHaveBeenCalledWith(PRODUCT_IMAGES_BUCKET);
      expect(mockUpload).toHaveBeenCalledWith(path, sampleBytes, {
        contentType: "image/webp",
        upsert: false,
      });
      expect(mockGetPublicUrl).toHaveBeenCalledWith(path);
      expect(publicUrl).toBe(expectedUrl);
    });

    it("throws when storage upload returns an error", async () => {
      const mockUpload = vi.fn().mockResolvedValue({
        data: null,
        error: new Error("Storage bucket not accessible"),
      });

      const mockClient = {
        storage: {
          from: vi.fn().mockReturnValue({
            upload: mockUpload,
          }),
        },
      } as unknown as SupabaseClient<Database>;

      await expect(uploadProductImage(mockClient, path, sampleBytes, "image/webp")).rejects.toThrow(
        /Storage bucket not accessible/i,
      );
    });
  });

  describe("deleteProductImage", () => {
    it("calls remove on product-images bucket with given path", async () => {
      const mockRemove = vi.fn().mockResolvedValue({
        data: [{ name: path }],
        error: null,
      });

      const mockClient = {
        storage: {
          from: vi.fn().mockReturnValue({
            remove: mockRemove,
          }),
        },
      } as unknown as SupabaseClient<Database>;

      await deleteProductImage(mockClient, path);

      expect(mockClient.storage.from).toHaveBeenCalledWith(PRODUCT_IMAGES_BUCKET);
      expect(mockRemove).toHaveBeenCalledWith([path]);
    });

    it("throws when storage remove returns an error", async () => {
      const mockRemove = vi.fn().mockResolvedValue({
        data: null,
        error: new Error("Permission denied deleting object"),
      });

      const mockClient = {
        storage: {
          from: vi.fn().mockReturnValue({
            remove: mockRemove,
          }),
        },
      } as unknown as SupabaseClient<Database>;

      await expect(deleteProductImage(mockClient, path)).rejects.toThrow(
        /Permission denied deleting object/i,
      );
    });
  });

  describe("manager-avatars private bucket helpers (#369)", () => {
    const userId = "a1111111-1111-4111-8111-111111111111";
    const avatarPath = `${userId}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp`;

    it("uploadManagerAvatar uploads to manager-avatars and returns the stored object path", async () => {
      const mockUpload = vi.fn().mockResolvedValue({ data: { path: avatarPath }, error: null });
      const mockClient = {
        storage: { from: vi.fn().mockReturnValue({ upload: mockUpload }) },
      } as unknown as SupabaseClient<Database>;

      const stored = await uploadManagerAvatar(mockClient, avatarPath, sampleBytes, "image/webp");
      expect(mockClient.storage.from).toHaveBeenCalledWith(MANAGER_AVATARS_BUCKET);
      expect(mockUpload).toHaveBeenCalledWith(avatarPath, sampleBytes, {
        contentType: "image/webp",
        upsert: false,
      });
      expect(stored).toBe(avatarPath);
    });

    it("uploadManagerAvatar throws on storage error", async () => {
      const mockUpload = vi.fn().mockResolvedValue({ data: null, error: new Error("too large") });
      const mockClient = {
        storage: { from: vi.fn().mockReturnValue({ upload: mockUpload }) },
      } as unknown as SupabaseClient<Database>;

      await expect(
        uploadManagerAvatar(mockClient, avatarPath, sampleBytes, "image/webp"),
      ).rejects.toThrow(/too large/i);
    });

    it("removeManagerAvatar deletes the object from manager-avatars and throws on error", async () => {
      const mockRemove = vi.fn().mockResolvedValue({ data: [{ name: avatarPath }], error: null });
      const mockClient = {
        storage: { from: vi.fn().mockReturnValue({ remove: mockRemove }) },
      } as unknown as SupabaseClient<Database>;

      await removeManagerAvatar(mockClient, avatarPath);
      expect(mockClient.storage.from).toHaveBeenCalledWith(MANAGER_AVATARS_BUCKET);
      expect(mockRemove).toHaveBeenCalledWith([avatarPath]);

      mockRemove.mockResolvedValueOnce({ data: null, error: new Error("denied") });
      await expect(removeManagerAvatar(mockClient, avatarPath)).rejects.toThrow(/denied/i);
    });

    it("downloadManagerAvatar returns the downloaded Blob and returns null on error", async () => {
      const blob = new Blob([sampleBytes], { type: "image/webp" });
      const mockDownload = vi.fn().mockResolvedValue({ data: blob, error: null });
      const mockClient = {
        storage: { from: vi.fn().mockReturnValue({ download: mockDownload }) },
      } as unknown as SupabaseClient<Database>;

      expect(await downloadManagerAvatar(mockClient, avatarPath)).toBe(blob);
      expect(mockClient.storage.from).toHaveBeenCalledWith(MANAGER_AVATARS_BUCKET);
      expect(mockDownload).toHaveBeenCalledWith(avatarPath);

      mockDownload.mockResolvedValueOnce({ data: null, error: new Error("not found") });
      expect(await downloadManagerAvatar(mockClient, avatarPath)).toBeNull();
    });
  });

  describe("feedback-screenshots private bucket helper (#514)", () => {
    const attachmentPath = "aa111111-1111-4111-8111-111111111111/0.webp";

    it("uploadFeedbackAttachment uploads webp bytes with upsert false and returns the stored object path", async () => {
      const mockUpload = vi.fn().mockResolvedValue({ data: { path: attachmentPath }, error: null });
      const mockClient = {
        storage: { from: vi.fn().mockReturnValue({ upload: mockUpload }) },
      } as unknown as SupabaseClient<Database>;

      const stored = await uploadFeedbackAttachment(mockClient, attachmentPath, sampleBytes);

      expect(mockClient.storage.from).toHaveBeenCalledWith(FEEDBACK_SCREENSHOTS_BUCKET);
      expect(mockUpload).toHaveBeenCalledWith(attachmentPath, sampleBytes, {
        contentType: "image/webp",
        upsert: false,
      });
      expect(stored).toBe(attachmentPath);
    });

    it("uploadFeedbackAttachment accepts a webp Blob payload and falls back to the requested path", async () => {
      const blob = new Blob([sampleBytes], { type: "image/webp" });
      const mockUpload = vi.fn().mockResolvedValue({ data: null, error: null });
      const mockClient = {
        storage: { from: vi.fn().mockReturnValue({ upload: mockUpload }) },
      } as unknown as SupabaseClient<Database>;

      const stored = await uploadFeedbackAttachment(mockClient, attachmentPath, blob, "image/webp");

      expect(mockUpload).toHaveBeenCalledWith(attachmentPath, blob, {
        contentType: "image/webp",
        upsert: false,
      });
      expect(stored).toBe(attachmentPath);
    });

    it("uploadFeedbackAttachment rejects non-webp contentType at runtime before calling storage", async () => {
      const mockUpload = vi.fn();
      const mockClient = {
        storage: { from: vi.fn().mockReturnValue({ upload: mockUpload }) },
      } as unknown as SupabaseClient<Database>;

      await expect(
        uploadFeedbackAttachment(
          mockClient,
          attachmentPath,
          sampleBytes,
          "image/png" as "image/webp",
        ),
      ).rejects.toThrow("Failed to upload feedback attachment.");
      expect(mockUpload).not.toHaveBeenCalled();
    });

    it("uploadFeedbackAttachment throws a generic message without leaking raw storage error text", async () => {
      const mockUpload = vi.fn().mockResolvedValue({
        data: null,
        error: new Error("sensitive internal bucket detail: already exists"),
      });
      const mockClient = {
        storage: { from: vi.fn().mockReturnValue({ upload: mockUpload }) },
      } as unknown as SupabaseClient<Database>;

      const err = await uploadFeedbackAttachment(
        mockClient,
        attachmentPath,
        sampleBytes,
        "image/webp",
      ).catch((caught: unknown) => caught);

      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toBe("Failed to upload feedback attachment.");
      expect((err as Error).message).not.toContain("sensitive internal");
      expect((err as Error).message).not.toContain("already exists");
    });
  });
});
