import { z } from "zod";
import { isoDateTimeSchema, uuidSchema } from "./common";
import { supportedLocaleSchema } from "./i18n";

export const FEEDBACK_SCREENSHOTS_BUCKET = "feedback-screenshots";

export const FEEDBACK_SURFACES = ["storefront", "manager"] as const;
export const FEEDBACK_THEMES = ["light", "dark", "system"] as const;
export const FEEDBACK_STATUSES = ["new", "triaged", "done"] as const;

/** Attachments are always downscaled to WebP in #515 so stored `.webp` paths match content. */
export const ALLOWED_FEEDBACK_ATTACHMENT_MIME_TYPES = ["image/webp"] as const;

/**
 * Beta feedback storage, validation, and rate-limit constants (#514).
 * Keep in sync with `supabase/migrations/20260101000049_beta_feedback.sql`
 * (`c_*` constants and `feedback-screenshots` bucket configuration).
 */
export const FEEDBACK = {
  BUCKET_NAME: FEEDBACK_SCREENSHOTS_BUCKET,
  MESSAGE_MIN_LENGTH: 10,
  MESSAGE_MAX_LENGTH: 4000,
  PATH_MAX_LENGTH: 512,
  VIEWPORT_MAX_LENGTH: 32,
  USER_AGENT_MAX_LENGTH: 512,
  RELEASE_MAX_LENGTH: 64,
  MAX_ATTACHMENTS: 3,
  MAX_ATTACHMENT_BYTES: 2 * 1024 * 1024, // 2 MB (2,097,152 bytes)
  UPLOAD_WINDOW_MINUTES: 15,
  ALLOWED_MIME_TYPES: ALLOWED_FEEDBACK_ATTACHMENT_MIME_TYPES,
  RATE_LIMIT_BUSINESS_MAX_PER_HOUR: 30,
  RATE_LIMIT_GLOBAL_MAX_PER_HOUR: 60,
  RATE_LIMIT_USER_MAX_PER_HOUR: 20,
  RATE_LIMIT_WINDOW_MS: 60 * 60 * 1000, // 1 hour
} as const;

// C0/C1 control characters (for single-line context metadata fields).
const METADATA_CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F-\u009F]/;

// Explicit ECMAScript WhiteSpace | LineTerminator class — mirrors `c_trim_pattern` and the
// `beta_feedback.message` CHECK in `20260101000049_beta_feedback.sql` verbatim so Zod and SQL
// handle NBSP (U+00A0), figure space (U+2007), narrow NBSP (U+202F), and BOM (U+FEFF) identically.
const EDGE_WHITESPACE_REGEX =
  /^[\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+|[\u0009-\u000D\u0020\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+$/g;

/** Trims leading/trailing whitespace using the exact character class enforced by migration 049. */
export function trimFeedbackText(value: string): string {
  return value.replace(EDGE_WHITESPACE_REGEX, "");
}

/** Site-relative path: leading slash, no whitespace. */
const FEEDBACK_PATH_PATTERN = /^\/[^\s]*$/;
/** `<width>x<height>` in CSS pixels. */
const FEEDBACK_VIEWPORT_PATTERN = /^\d{2,5}x\d{2,5}$/;

const codePointLength = (value: string): number => [...value].length;

function optionalMetadataSchema(maxLength: number, label: string, pattern?: RegExp) {
  return z
    .string()
    .refine(
      (value) => !METADATA_CONTROL_CHARS_REGEX.test(value) && value.isWellFormed(),
      `${label} contains invalid characters`,
    )
    .transform(trimFeedbackText)
    .refine(
      (value) => codePointLength(value) <= maxLength,
      `${label} must be at most ${maxLength} characters`,
    )
    .refine(
      (value) => pattern === undefined || value.length === 0 || pattern.test(value),
      `${label} has an invalid format`,
    )
    .transform((value) => (value.length === 0 ? null : value))
    .nullable()
    .optional()
    .transform((value) => value ?? null);
}

export const feedbackSurfaceSchema = z.enum(FEEDBACK_SURFACES);
export type FeedbackSurface = z.infer<typeof feedbackSurfaceSchema>;

export const feedbackThemeSchema = z.enum(FEEDBACK_THEMES);
export type FeedbackTheme = z.infer<typeof feedbackThemeSchema>;

export const feedbackStatusSchema = z.enum(FEEDBACK_STATUSES);
export type FeedbackStatus = z.infer<typeof feedbackStatusSchema>;

export const feedbackAttachmentMimeTypeSchema = z.enum(ALLOWED_FEEDBACK_ATTACHMENT_MIME_TYPES);
export type FeedbackAttachmentMimeType = z.infer<typeof feedbackAttachmentMimeTypeSchema>;

export const feedbackPathSchema = z
  .string()
  .refine(
    (value) => !METADATA_CONTROL_CHARS_REGEX.test(value) && value.isWellFormed(),
    "Path contains invalid characters",
  )
  .transform(trimFeedbackText)
  .refine((value) => {
    const length = codePointLength(value);
    return length >= 1 && length <= FEEDBACK.PATH_MAX_LENGTH;
  }, `Path must be between 1 and ${FEEDBACK.PATH_MAX_LENGTH} characters`)
  .refine(
    (value) => FEEDBACK_PATH_PATTERN.test(value),
    "Path must start with / and contain no spaces",
  );

export const feedbackMessageSchema = z
  .string()
  .refine(
    (value) => !value.includes("\u0000") && value.isWellFormed(),
    "Message contains invalid characters",
  )
  .transform(trimFeedbackText)
  .refine((value) => {
    const length = codePointLength(value);
    return length >= FEEDBACK.MESSAGE_MIN_LENGTH && length <= FEEDBACK.MESSAGE_MAX_LENGTH;
  }, `Message must be between ${FEEDBACK.MESSAGE_MIN_LENGTH} and ${FEEDBACK.MESSAGE_MAX_LENGTH} characters`);

export const feedbackAttachmentSchema = z.object({
  mimeType: feedbackAttachmentMimeTypeSchema,
  sizeBytes: z
    .number()
    .int()
    .min(1, "Attachment cannot be empty")
    .max(FEEDBACK.MAX_ATTACHMENT_BYTES, "Attachment exceeds 2 MB limit"),
});
export type FeedbackAttachmentMeta = z.infer<typeof feedbackAttachmentSchema>;

export const feedbackAttachmentCountSchema = z.number().int().min(0).max(FEEDBACK.MAX_ATTACHMENTS);

export const feedbackAttachmentPathSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-2]\.webp$/,
    "Invalid feedback attachment path",
  );

const feedbackContextFields = {
  surface: feedbackSurfaceSchema,
  path: feedbackPathSchema,
  locale: supportedLocaleSchema,
  theme: feedbackThemeSchema
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  viewport: optionalMetadataSchema(
    FEEDBACK.VIEWPORT_MAX_LENGTH,
    "Viewport",
    FEEDBACK_VIEWPORT_PATTERN,
  ),
  userAgent: optionalMetadataSchema(FEEDBACK.USER_AGENT_MAX_LENGTH, "User agent"),
  release: optionalMetadataSchema(FEEDBACK.RELEASE_MAX_LENGTH, "Release"),
  message: feedbackMessageSchema,
};

/** Input accepted when submitting beta feedback (with validated attachment metadata). */
export const submitFeedbackInputSchema = z.object({
  ...feedbackContextFields,
  attachments: z
    .array(feedbackAttachmentSchema)
    .max(FEEDBACK.MAX_ATTACHMENTS, `At most ${FEEDBACK.MAX_ATTACHMENTS} attachments allowed`)
    .default([]),
});
export type SubmitFeedbackInput = z.input<typeof submitFeedbackInputSchema>;
export type ParsedSubmitFeedbackInput = z.infer<typeof submitFeedbackInputSchema>;

/** Repository / RPC input for persisting a feedback row and pre-recording attachment paths. */
export const submitFeedbackRepoInputSchema = z.object({
  businessId: uuidSchema,
  ...feedbackContextFields,
  attachmentCount: feedbackAttachmentCountSchema.default(0),
});
export type SubmitFeedbackRepoInput = z.input<typeof submitFeedbackRepoInputSchema>;
export type ParsedSubmitFeedbackRepoInput = z.infer<typeof submitFeedbackRepoInputSchema>;

export const submitFeedbackResultSchema = z.object({
  feedbackId: uuidSchema,
  attachmentPaths: z.array(feedbackAttachmentPathSchema).max(FEEDBACK.MAX_ATTACHMENTS),
});
export type SubmitFeedbackResult = z.infer<typeof submitFeedbackResultSchema>;

export const betaFeedbackSchema = z.object({
  id: uuidSchema,
  createdAt: isoDateTimeSchema,
  surface: feedbackSurfaceSchema,
  path: feedbackPathSchema,
  locale: supportedLocaleSchema,
  theme: feedbackThemeSchema.nullable(),
  viewport: z.string().max(FEEDBACK.VIEWPORT_MAX_LENGTH).nullable(),
  userAgent: z.string().max(FEEDBACK.USER_AGENT_MAX_LENGTH).nullable(),
  release: z.string().max(FEEDBACK.RELEASE_MAX_LENGTH).nullable(),
  businessId: uuidSchema,
  memberUserId: uuidSchema.nullable(),
  message: feedbackMessageSchema,
  attachmentPaths: z.array(feedbackAttachmentPathSchema).max(FEEDBACK.MAX_ATTACHMENTS),
  status: feedbackStatusSchema,
  triageNote: z.string().nullable(),
});
export type BetaFeedback = z.infer<typeof betaFeedbackSchema>;

export type FeedbackRepoErrorCode =
  "FEEDBACK_INVALID" | "FORBIDDEN" | "BUSINESS_NOT_FOUND" | "RATE_LIMITED" | "INTERNAL_ERROR";

/** Typed repository error for beta feedback mutations with client-safe messages. */
export class FeedbackRepoError extends Error {
  readonly code: FeedbackRepoErrorCode;

  constructor(message: string, code: FeedbackRepoErrorCode = "INTERNAL_ERROR") {
    super(message);
    this.name = "FeedbackRepoError";
    this.code = code;
  }
}

/** Builds the canonical pre-recorded attachment paths (`<feedbackId>/<n>.webp`). */
export function buildFeedbackAttachmentPaths(feedbackId: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => `${feedbackId}/${index}.webp`);
}
