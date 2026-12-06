import { describe, expect, it } from "vitest";
import {
  ALLOWED_FEEDBACK_ATTACHMENT_MIME_TYPES,
  betaFeedbackSchema,
  buildFeedbackAttachmentPaths,
  FEEDBACK,
  FEEDBACK_SCREENSHOTS_BUCKET,
  feedbackAttachmentPathSchema,
  feedbackAttachmentSchema,
  FeedbackRepoError,
  submitFeedbackInputSchema,
  submitFeedbackRepoInputSchema,
  submitFeedbackResultSchema,
  trimFeedbackText,
} from "../feedback";

const VALID_BUSINESS_ID = "fb000000-0000-4000-8000-000000000001";
const VALID_FEEDBACK_ID = "aa111111-1111-4111-8111-111111111111";

describe("feedback domain (#514)", () => {
  describe("FEEDBACK constants", () => {
    it("aligns bucket name, limits, MIME allowlist and rate-limit constants with migration 049", () => {
      expect(FEEDBACK_SCREENSHOTS_BUCKET).toBe("feedback-screenshots");
      expect(FEEDBACK.BUCKET_NAME).toBe("feedback-screenshots");
      expect(FEEDBACK.MESSAGE_MIN_LENGTH).toBe(10);
      expect(FEEDBACK.MESSAGE_MAX_LENGTH).toBe(4000);
      expect(FEEDBACK.PATH_MAX_LENGTH).toBe(512);
      expect(FEEDBACK.VIEWPORT_MAX_LENGTH).toBe(32);
      expect(FEEDBACK.USER_AGENT_MAX_LENGTH).toBe(512);
      expect(FEEDBACK.RELEASE_MAX_LENGTH).toBe(64);
      expect(FEEDBACK.MAX_ATTACHMENTS).toBe(3);
      expect(FEEDBACK.MAX_ATTACHMENT_BYTES).toBe(2 * 1024 * 1024);
      expect(FEEDBACK.UPLOAD_WINDOW_MINUTES).toBe(15);
      expect(FEEDBACK.ALLOWED_MIME_TYPES).toEqual(["image/webp"]);
      expect(ALLOWED_FEEDBACK_ATTACHMENT_MIME_TYPES).toBe(FEEDBACK.ALLOWED_MIME_TYPES);
      expect(FEEDBACK.RATE_LIMIT_BUSINESS_MAX_PER_HOUR).toBe(30);
      expect(FEEDBACK.RATE_LIMIT_GLOBAL_MAX_PER_HOUR).toBe(60);
      expect(FEEDBACK.RATE_LIMIT_WINDOW_MS).toBe(60 * 60 * 1000);
    });
  });

  describe("submitFeedbackInputSchema", () => {
    const baseInput = {
      surface: "storefront" as const,
      path: "/en/menu",
      locale: "en" as const,
      message: "Checkout button clips on small screens.",
    };

    it("parses a minimal valid payload and normalizes omitted optional fields", () => {
      const parsed = submitFeedbackInputSchema.parse(baseInput);
      expect(parsed).toEqual({
        surface: "storefront",
        path: "/en/menu",
        locale: "en",
        theme: null,
        viewport: null,
        userAgent: null,
        release: null,
        message: "Checkout button clips on small screens.",
        attachments: [],
      });
    });

    it("parses a full manager payload with up to 3 valid attachments", () => {
      const parsed = submitFeedbackInputSchema.parse({
        surface: "manager",
        path: "  /manage/orders  ",
        locale: "fr",
        theme: "dark",
        viewport: " 390x844 ",
        userAgent: "Mozilla/5.0 (iPhone)",
        release: "  abc1234  ",
        message: "\n  First line\nSecond line of details.  \n",
        attachments: [
          { mimeType: "image/webp", sizeBytes: 1 },
          { mimeType: "image/webp", sizeBytes: 512_000 },
          { mimeType: "image/webp", sizeBytes: FEEDBACK.MAX_ATTACHMENT_BYTES },
        ],
      });

      expect(parsed.path).toBe("/manage/orders");
      expect(parsed.viewport).toBe("390x844");
      expect(parsed.release).toBe("abc1234");
      expect(parsed.message).toBe("First line\nSecond line of details.");
      expect(parsed.attachments).toHaveLength(3);
    });

    it("normalizes blank optional metadata strings to null", () => {
      const parsed = submitFeedbackInputSchema.parse({
        ...baseInput,
        theme: null,
        viewport: "   ",
        userAgent: "",
        release: "  ",
      });
      expect(parsed.theme).toBeNull();
      expect(parsed.viewport).toBeNull();
      expect(parsed.userAgent).toBeNull();
      expect(parsed.release).toBeNull();
    });

    it("measures message length by Unicode code points to match Postgres char_length", () => {
      // 5 astral emoji = 10 UTF-16 code units, only 5 code points → rejected
      expect(
        submitFeedbackInputSchema.safeParse({ ...baseInput, message: "😀".repeat(5) }).success,
      ).toBe(false);
      // 10 astral emoji = 10 code points → accepted
      expect(
        submitFeedbackInputSchema.safeParse({ ...baseInput, message: "😀".repeat(10) }).success,
      ).toBe(true);
      // 4000 code points → accepted; 4001 → rejected
      expect(
        submitFeedbackInputSchema.safeParse({ ...baseInput, message: "a".repeat(4000) }).success,
      ).toBe(true);
      expect(
        submitFeedbackInputSchema.safeParse({ ...baseInput, message: "a".repeat(4001) }).success,
      ).toBe(false);
    });

    it("trims NBSP, narrow NBSP, figure space, and BOM identically to SQL while keeping internal NBSP", () => {
      // 11 chars total, only 5 after stripping NBSP / narrow NBSP / figure space / BOM
      expect(
        submitFeedbackInputSchema.safeParse({
          ...baseInput,
          message: "\u00A0\u00A0\u202Fshort\u2007\uFEFF\u00A0",
        }).success,
      ).toBe(false);

      expect(
        submitFeedbackInputSchema.safeParse({
          ...baseInput,
          path: "\u00A0\u202F\uFEFF",
        }).success,
      ).toBe(false);

      const parsed = submitFeedbackInputSchema.parse({
        ...baseInput,
        path: "\u00A0/en/menu\u202F",
        viewport: "\u00A0\u202F\uFEFF",
        message: "\u00A0\u202F\uFEFF  Hello\u00A0world!  \u2007\u00A0",
      });
      expect(parsed.path).toBe("/en/menu");
      expect(parsed.viewport).toBeNull();
      expect(parsed.message).toBe("Hello\u00A0world!");
      expect(trimFeedbackText("\u00A0\t\n text \u202F\uFEFF")).toBe("text");
    });

    it("rejects short trimmed messages, NUL bytes and lone surrogates", () => {
      for (const message of [
        "123456789",
        "   short \n\t ",
        "          ",
        "valid message\u0000with nul",
        "valid message\uD800surrogate",
      ]) {
        expect(submitFeedbackInputSchema.safeParse({ ...baseInput, message }).success).toBe(false);
      }
    });

    it("rejects invalid surface, locale, and theme values", () => {
      expect(submitFeedbackInputSchema.safeParse({ ...baseInput, surface: "admin" }).success).toBe(
        false,
      );
      expect(submitFeedbackInputSchema.safeParse({ ...baseInput, locale: "de" }).success).toBe(
        false,
      );
      expect(submitFeedbackInputSchema.safeParse({ ...baseInput, theme: "neon" }).success).toBe(
        false,
      );
    });

    it("rejects blank, overlong, or control-character path and metadata fields", () => {
      expect(submitFeedbackInputSchema.safeParse({ ...baseInput, path: "   " }).success).toBe(
        false,
      );
      expect(
        submitFeedbackInputSchema.safeParse({ ...baseInput, path: `/${"p".repeat(512)}` }).success,
      ).toBe(false);
      expect(submitFeedbackInputSchema.safeParse({ ...baseInput, path: "/en\nmenu" }).success).toBe(
        false,
      );
      expect(
        submitFeedbackInputSchema.safeParse({ ...baseInput, viewport: "v".repeat(33) }).success,
      ).toBe(false);
      expect(
        submitFeedbackInputSchema.safeParse({ ...baseInput, viewport: "390\rx844" }).success,
      ).toBe(false);
      expect(
        submitFeedbackInputSchema.safeParse({ ...baseInput, userAgent: "u".repeat(513) }).success,
      ).toBe(false);
      expect(
        submitFeedbackInputSchema.safeParse({ ...baseInput, release: "r".repeat(65) }).success,
      ).toBe(false);
    });

    it("rejects more than 3 attachments, unsupported MIME types, empty or oversized files", () => {
      const validFile = { mimeType: "image/webp" as const, sizeBytes: 1024 };
      expect(
        submitFeedbackInputSchema.safeParse({
          ...baseInput,
          attachments: [validFile, validFile, validFile, validFile],
        }).success,
      ).toBe(false);

      for (const bad of [
        { mimeType: "image/png", sizeBytes: 100 },
        { mimeType: "image/jpeg", sizeBytes: 100 },
        { mimeType: "image/gif", sizeBytes: 100 },
        { mimeType: "image/avif", sizeBytes: 100 },
        { mimeType: "image/svg+xml", sizeBytes: 100 },
        { mimeType: "application/pdf", sizeBytes: 100 },
        { mimeType: "image/webp", sizeBytes: 0 },
        { mimeType: "image/webp", sizeBytes: -5 },
        { mimeType: "image/webp", sizeBytes: 12.5 },
        { mimeType: "image/webp", sizeBytes: FEEDBACK.MAX_ATTACHMENT_BYTES + 1 },
      ]) {
        expect(feedbackAttachmentSchema.safeParse(bad).success).toBe(false);
      }
    });
  });

  describe("submitFeedbackRepoInputSchema", () => {
    it("validates businessId UUID and attachmentCount bounds (0..3, default 0)", () => {
      const parsed = submitFeedbackRepoInputSchema.parse({
        businessId: VALID_BUSINESS_ID,
        surface: "storefront",
        path: "/en",
        locale: "en",
        message: "Order summary total looks right.",
      });
      expect(parsed.attachmentCount).toBe(0);
      expect(parsed.businessId).toBe(VALID_BUSINESS_ID);

      expect(
        submitFeedbackRepoInputSchema.safeParse({
          businessId: "not-a-uuid",
          surface: "storefront",
          path: "/en",
          locale: "en",
          message: "Order summary total looks right.",
        }).success,
      ).toBe(false);

      for (const badCount of [-1, 4, 1.5]) {
        expect(
          submitFeedbackRepoInputSchema.safeParse({
            businessId: VALID_BUSINESS_ID,
            surface: "storefront",
            path: "/en",
            locale: "en",
            message: "Order summary total looks right.",
            attachmentCount: badCount,
          }).success,
        ).toBe(false);
      }
    });
  });

  describe("attachment paths, result schema, record schema and error class", () => {
    it("builds canonical <feedbackId>/<n>.webp attachment paths", () => {
      expect(buildFeedbackAttachmentPaths(VALID_FEEDBACK_ID, 0)).toEqual([]);
      expect(buildFeedbackAttachmentPaths(VALID_FEEDBACK_ID, 1)).toEqual([
        `${VALID_FEEDBACK_ID}/0.webp`,
      ]);
      expect(buildFeedbackAttachmentPaths(VALID_FEEDBACK_ID, 3)).toEqual([
        `${VALID_FEEDBACK_ID}/0.webp`,
        `${VALID_FEEDBACK_ID}/1.webp`,
        `${VALID_FEEDBACK_ID}/2.webp`,
      ]);
    });

    it("validates submitFeedbackResultSchema and rejects malformed paths", () => {
      const result = submitFeedbackResultSchema.parse({
        feedbackId: VALID_FEEDBACK_ID,
        attachmentPaths: [`${VALID_FEEDBACK_ID}/0.webp`, `${VALID_FEEDBACK_ID}/1.webp`],
      });
      expect(result.attachmentPaths).toHaveLength(2);

      for (const badPath of [
        `${VALID_FEEDBACK_ID}/3.webp`,
        `${VALID_FEEDBACK_ID}/0.png`,
        `${VALID_FEEDBACK_ID.toUpperCase()}/0.webp`,
        `/${VALID_FEEDBACK_ID}/0.webp`,
        `${VALID_FEEDBACK_ID}/../0.webp`,
        "0.webp",
      ]) {
        expect(feedbackAttachmentPathSchema.safeParse(badPath).success).toBe(false);
      }
    });

    it("parses a stored BetaFeedback record", () => {
      const record = betaFeedbackSchema.parse({
        id: VALID_FEEDBACK_ID,
        createdAt: "2026-12-06T12:00:00.000Z",
        surface: "manager",
        path: "/manage/products",
        locale: "fr",
        theme: "system",
        viewport: "1280x720",
        userAgent: "Chrome",
        release: "1952256",
        businessId: VALID_BUSINESS_ID,
        memberUserId: null,
        message: "Stock badge slightly misaligned.",
        attachmentPaths: [`${VALID_FEEDBACK_ID}/0.webp`],
        status: "new",
        triageNote: null,
      });
      expect(record.status).toBe("new");
    });

    it("constructs FeedbackRepoError with typed code and default INTERNAL_ERROR", () => {
      const rateErr = new FeedbackRepoError("Too many requests", "RATE_LIMITED");
      expect(rateErr).toBeInstanceOf(Error);
      expect(rateErr.name).toBe("FeedbackRepoError");
      expect(rateErr.code).toBe("RATE_LIMITED");
      expect(rateErr.message).toBe("Too many requests");

      const defaultErr = new FeedbackRepoError("Unexpected");
      expect(defaultErr.code).toBe("INTERNAL_ERROR");
    });
  });
});
