import {
  FEEDBACK,
  feedbackAttachmentSchema,
  feedbackMessageSchema,
  trimFeedbackText,
} from "@/domain/feedback";
import { interpolate, type FeedbackDictionary } from "@/domain/i18n";

export const ALLOWED_FEEDBACK_PICKER_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

export type FeedbackMessageValidationResult =
  { readonly ok: true; readonly value: string } | { readonly ok: false; readonly error: string };

/** Counts Unicode code points after applying the exact edge-whitespace trim from migration 049. */
export function countFeedbackCodePoints(value: string): number {
  return [...trimFeedbackText(value)].length;
}

/** Validates a feedback message with the shared Zod schema and returns localized error text. */
export function validateFeedbackMessage(
  rawMessage: string,
  dict: FeedbackDictionary,
): FeedbackMessageValidationResult {
  const parsed = feedbackMessageSchema.safeParse(rawMessage);
  if (parsed.success) {
    return { ok: true, value: parsed.data };
  }

  const length = countFeedbackCodePoints(rawMessage);
  if (length < FEEDBACK.MESSAGE_MIN_LENGTH) {
    return {
      ok: false,
      error: interpolate(dict.validationMessageTooShort, {
        min: FEEDBACK.MESSAGE_MIN_LENGTH,
      }),
    };
  }

  if (length > FEEDBACK.MESSAGE_MAX_LENGTH) {
    return {
      ok: false,
      error: interpolate(dict.validationMessageTooLong, {
        max: FEEDBACK.MESSAGE_MAX_LENGTH,
      }),
    };
  }

  return { ok: false, error: dict.validationMessageInvalid };
}

/** Validates a downscaled WebP screenshot Blob against the shared domain attachment schema. */
export function isValidFeedbackAttachmentBlob(blob: Blob): boolean {
  return feedbackAttachmentSchema.safeParse({
    mimeType: blob.type,
    sizeBytes: blob.size,
  }).success;
}

/** True when the bytes start with a WebP RIFF container header (`RIFF....WEBP`). */
export function hasWebpRiffHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
}
