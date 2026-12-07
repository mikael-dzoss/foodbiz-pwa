import { FEEDBACK } from "@/domain/feedback";
import { ALLOWED_FEEDBACK_PICKER_MIME_TYPES, isValidFeedbackAttachmentBlob } from "./validation";

export const FEEDBACK_IMAGE_MAX_LONGEST_SIDE = 1600;
const WEBP_QUALITY_STEPS = [0.85, 0.72, 0.55] as const;

export type DownscaleImageErrorCode = "UNSUPPORTED_TYPE" | "TOO_LARGE" | "PROCESSING_FAILED";

export type DownscaleImageResult =
  | {
      readonly ok: true;
      readonly blob: Blob;
      readonly name: string;
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly ok: false;
      readonly code: DownscaleImageErrorCode;
    };

/** Pure target dimension calculation capping the longest side to `maxLongestSide` (1600 px). */
export function computeDownscaledDimensions(
  width: number,
  height: number,
  maxLongestSide = FEEDBACK_IMAGE_MAX_LONGEST_SIDE,
): { width: number; height: number } | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  const longestSide = Math.max(width, height);
  if (longestSide <= maxLongestSide) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = maxLongestSide / longestSide;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function toWebpFilename(filename: string): string {
  const base = filename.trim().replace(/\.[^/.]+$/, "");
  return `${base || "screenshot"}.webp`;
}

function isAllowedPickerType(mimeType: string): boolean {
  return ALLOWED_FEEDBACK_PICKER_MIME_TYPES.includes(
    mimeType.toLowerCase() as (typeof ALLOWED_FEEDBACK_PICKER_MIME_TYPES)[number],
  );
}

type DecodedImage = {
  readonly source: CanvasImageSource;
  readonly width: number;
  readonly height: number;
  readonly cleanup: () => void;
};

async function decodeWithHtmlImage(file: File): Promise<DecodedImage> {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    throw new Error("Image decoding is unavailable.");
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Failed to decode image."));
      element.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => {
          if (typeof bitmap.close === "function") {
            bitmap.close();
          }
        },
      };
    } catch {
      // Fall back to HTMLImageElement if createImageBitmap rejects on this file/browser.
    }
  }
  return decodeWithHtmlImage(file);
}

async function encodeWithOffscreenCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  quality: number,
): Promise<Blob | null> {
  if (typeof OffscreenCanvas === "undefined") return null;
  try {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx || typeof canvas.convertToBlob !== "function") return null;
    ctx.drawImage(source, 0, 0, width, height);
    const blob = await canvas.convertToBlob({ type: "image/webp", quality });
    return blob.type === "image/webp" ? blob : null;
  } catch {
    return null;
  }
}

async function encodeWithHtmlCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  quality: number,
): Promise<Blob | null> {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx || typeof canvas.toBlob !== "function") return null;
  ctx.drawImage(source, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((result) => resolve(result), "image/webp", quality);
  });
  return blob && blob.type === "image/webp" ? blob : null;
}

/**
 * Downscales a user-picked PNG/JPEG/WebP screenshot to ≤ 1600 px on its longest side and
 * re-encodes it as `image/webp` via `OffscreenCanvas` / `createImageBitmap` with `<canvas>`
 * fallback. Rejects if the final WebP still exceeds 2 MB.
 */
export async function downscaleFeedbackImage(file: File): Promise<DownscaleImageResult> {
  if (!isAllowedPickerType(file.type)) {
    return { ok: false, code: "UNSUPPORTED_TYPE" };
  }
  if (file.size <= 0) {
    return { ok: false, code: "PROCESSING_FAILED" };
  }

  let decoded: DecodedImage | null = null;
  try {
    decoded = await decodeImage(file);
    const target = computeDownscaledDimensions(decoded.width, decoded.height);
    if (!target) {
      return { ok: false, code: "PROCESSING_FAILED" };
    }

    let oversized = false;
    for (const quality of WEBP_QUALITY_STEPS) {
      const offscreenBlob = await encodeWithOffscreenCanvas(
        decoded.source,
        target.width,
        target.height,
        quality,
      );
      const blob =
        offscreenBlob ??
        (await encodeWithHtmlCanvas(decoded.source, target.width, target.height, quality));

      if (!blob) {
        return { ok: false, code: "PROCESSING_FAILED" };
      }

      if (blob.size > FEEDBACK.MAX_ATTACHMENT_BYTES) {
        oversized = true;
        continue;
      }

      if (isValidFeedbackAttachmentBlob(blob)) {
        return {
          ok: true,
          blob,
          name: toWebpFilename(file.name),
          width: target.width,
          height: target.height,
        };
      }
    }

    return { ok: false, code: oversized ? "TOO_LARGE" : "PROCESSING_FAILED" };
  } catch {
    return { ok: false, code: "PROCESSING_FAILED" };
  } finally {
    decoded?.cleanup();
  }
}
