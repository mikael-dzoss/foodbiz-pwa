import { afterEach, describe, expect, it, vi } from "vitest";
import { FEEDBACK } from "@/domain/feedback";
import {
  FEEDBACK_IMAGE_MAX_LONGEST_SIDE,
  computeDownscaledDimensions,
  downscaleFeedbackImage,
  toWebpFilename,
} from "../image-downscale";

describe("feedback image downscale helper (#515)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("computes aspect-preserving dimensions capped at 1600 px on the longest side", () => {
    expect(computeDownscaledDimensions(800, 600)).toEqual({ width: 800, height: 600 });
    expect(computeDownscaledDimensions(1600, 1200)).toEqual({ width: 1600, height: 1200 });
    expect(computeDownscaledDimensions(3200, 1600)).toEqual({
      width: FEEDBACK_IMAGE_MAX_LONGEST_SIDE,
      height: 800,
    });
    expect(computeDownscaledDimensions(1200, 2400)).toEqual({
      width: 800,
      height: FEEDBACK_IMAGE_MAX_LONGEST_SIDE,
    });
    expect(computeDownscaledDimensions(0, 500)).toBeNull();
    expect(computeDownscaledDimensions(500, -10)).toBeNull();
  });

  it("normalizes filenames to .webp", () => {
    expect(toWebpFilename("Screenshot 2026.png")).toBe("Screenshot 2026.webp");
    expect(toWebpFilename("photo.jpeg")).toBe("photo.webp");
    expect(toWebpFilename("   ")).toBe("screenshot.webp");
  });

  it("rejects unsupported MIME types and zero-byte files", async () => {
    const gif = new File([new Uint8Array([1, 2, 3])], "anim.gif", { type: "image/gif" });
    await expect(downscaleFeedbackImage(gif)).resolves.toEqual({
      ok: false,
      code: "UNSUPPORTED_TYPE",
    });

    const empty = new File([], "empty.png", { type: "image/png" });
    await expect(downscaleFeedbackImage(empty)).resolves.toEqual({
      ok: false,
      code: "PROCESSING_FAILED",
    });
  });

  it("downscales via createImageBitmap + OffscreenCanvas to image/webp and closes bitmap", async () => {
    const close = vi.fn();
    const drawImage = vi.fn();
    const convertToBlob = vi.fn(
      async () => new Blob([new Uint8Array(1024)], { type: "image/webp" }),
    );

    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width: 3200, height: 2400, close })),
    );
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        width: number;
        height: number;
        constructor(width: number, height: number) {
          this.width = width;
          this.height = height;
        }
        getContext() {
          return { drawImage };
        }
        convertToBlob = convertToBlob;
      },
    );

    const png = new File([new Uint8Array([1, 2, 3, 4])], "capture.png", { type: "image/png" });
    const result = await downscaleFeedbackImage(png);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.name).toBe("capture.webp");
      expect(result.width).toBe(1600);
      expect(result.height).toBe(1200);
      expect(result.blob.type).toBe("image/webp");
    }
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1600, 1200);
    expect(convertToBlob).toHaveBeenCalledWith({ type: "image/webp", quality: 0.85 });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("falls back to <canvas> and HTMLImageElement when OffscreenCanvas and createImageBitmap are unavailable", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    vi.stubGlobal("OffscreenCanvas", undefined);

    const revokeObjectURL = vi.fn();
    const createObjectURL = vi.fn(() => "blob:mock-url");
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });

    class MockImage {
      naturalWidth = 1000;
      naturalHeight = 2000;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal("Image", MockImage);

    const drawImage = vi.fn();
    const toBlob = vi.fn((cb: (b: Blob | null) => void) =>
      cb(new Blob([new Uint8Array(512)], { type: "image/webp" })),
    );
    const createElementSpy = vi.spyOn(document, "createElement").mockImplementation(((
      tag: string,
    ) => {
      if (tag === "canvas") {
        return {
          width: 0,
          height: 0,
          getContext: () => ({ drawImage }),
          toBlob,
        } as unknown as HTMLCanvasElement;
      }
      return document.createElementNS("http://www.w3.org/1999/xhtml", tag);
    }) as typeof document.createElement);

    const jpeg = new File([new Uint8Array([1, 2, 3])], "photo.jpg", { type: "image/jpeg" });
    const result = await downscaleFeedbackImage(jpeg);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.width).toBe(800);
      expect(result.height).toBe(1600);
      expect(result.name).toBe("photo.webp");
      expect(result.blob.type).toBe("image/webp");
    }
    expect(createElementSpy).toHaveBeenCalledWith("canvas");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-url");
  });

  it("retries lower WebP qualities and returns TOO_LARGE if still > 2 MB", async () => {
    const close = vi.fn();
    const convertToBlob = vi.fn(
      async () =>
        new Blob([new Uint8Array(FEEDBACK.MAX_ATTACHMENT_BYTES + 1)], { type: "image/webp" }),
    );

    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width: 1600, height: 1200, close })),
    );
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        getContext() {
          return { drawImage: vi.fn() };
        }
        convertToBlob = convertToBlob;
      },
    );

    const huge = new File([new Uint8Array([1, 2, 3])], "huge.webp", { type: "image/webp" });
    const result = await downscaleFeedbackImage(huge);

    expect(result).toEqual({ ok: false, code: "TOO_LARGE" });
    expect(convertToBlob).toHaveBeenCalledTimes(3);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("returns PROCESSING_FAILED when canvas 2D context is unavailable", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width: 100, height: 100, close: vi.fn() })),
    );
    vi.stubGlobal("OffscreenCanvas", undefined);
    vi.spyOn(document, "createElement").mockReturnValue({
      width: 0,
      height: 0,
      getContext: () => null,
    } as unknown as HTMLCanvasElement);

    const png = new File([new Uint8Array([1, 2])], "bad.png", { type: "image/png" });
    await expect(downscaleFeedbackImage(png)).resolves.toEqual({
      ok: false,
      code: "PROCESSING_FAILED",
    });
  });
});
