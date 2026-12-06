"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { isBetaMode } from "@/config/beta";
import { getServerEnv } from "@/config/env";
import {
  FEEDBACK,
  FeedbackRepoError,
  feedbackAttachmentSchema,
  submitFeedbackInputSchema,
  type SubmitFeedbackResult,
} from "@/domain/feedback";
import { defineAction } from "@/lib/actions/define-action";
import { ActionError } from "@/lib/actions/types";
import { logAntiAbuseRejection } from "@/lib/anti-abuse-log";
import { getManagerSession } from "@/lib/auth";
import { logEvent } from "@/lib/log";
import { getGlobalRateLimiter } from "@/lib/rate-limiter";
import { getRepositories } from "@/lib/repositories";
import { getStorefrontBusinessId } from "@/lib/repositories/storefront";
import { readClientIp } from "@/lib/request/client-ip";
import { createClient } from "@/lib/supabase/server";
import { uploadFeedbackAttachment } from "@/lib/supabase/storage";

/** Owner decision (#514/#515): cap anonymous/tester feedback submissions at 20 per hour per IP. */
const FEEDBACK_IP_RATE_LIMIT_MAX_PER_HOUR = 20;

const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F-\u009F]/g;

export interface SubmitFeedbackActionData {
  readonly feedbackId: string;
  readonly attachmentPaths: string[];
  /**
   * Number of screenshots whose Storage upload failed after the feedback row was created.
   * Because `submit_beta_feedback` already committed the feedback row and pre-recorded its
   * paths, we return `ok: true` with this non-zero count so the client can surface a
   * non-blocking notice and clear the draft instead of encouraging duplicate submissions.
   */
  readonly failedAttachmentCount: number;
}

function isFileBlob(value: FormDataEntryValue): value is File {
  return typeof value !== "string" && typeof value.arrayBuffer === "function";
}

function readOptionalString(value: FormDataEntryValue | null): string | null {
  if (typeof value !== "string") return null;
  return value.trim() === "" ? null : value;
}

function sanitizeOptionalHeader(raw: string | null | undefined, maxLength: number): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(CONTROL_CHARS_REGEX, " ").trim().slice(0, maxLength).trim();
  return cleaned.length > 0 ? cleaned : null;
}

const feedbackFormDataSchema = z
  .custom<FormData>(
    (value): value is FormData => typeof FormData !== "undefined" && value instanceof FormData,
    "Invalid feedback form payload",
  )
  .transform((formData, ctx) => {
    const rawAttachments = formData.getAll("attachments");
    if (rawAttachments.length > FEEDBACK.MAX_ATTACHMENTS) {
      ctx.addIssue({
        code: "custom",
        path: ["attachments"],
        message: `At most ${FEEDBACK.MAX_ATTACHMENTS} attachments allowed`,
      });
    }

    const files: File[] = [];
    const attachmentMeta: Array<{ mimeType: string; sizeBytes: number }> = [];

    for (const entry of rawAttachments) {
      if (!isFileBlob(entry)) {
        ctx.addIssue({
          code: "custom",
          path: ["attachments"],
          message: "Attachment must be a file",
        });
        continue;
      }
      const metaParsed = feedbackAttachmentSchema.safeParse({
        mimeType: entry.type,
        sizeBytes: entry.size,
      });
      if (!metaParsed.success) {
        for (const issue of metaParsed.error.issues) {
          ctx.addIssue({
            code: "custom",
            path: ["attachments"],
            message: issue.message,
          });
        }
        continue;
      }
      files.push(entry);
      attachmentMeta.push(metaParsed.data);
    }

    const inputParsed = submitFeedbackInputSchema.safeParse({
      surface: formData.get("surface"),
      path: formData.get("path"),
      locale: formData.get("locale"),
      theme: readOptionalString(formData.get("theme")),
      viewport: readOptionalString(formData.get("viewport")),
      message: formData.get("message"),
      attachments: attachmentMeta,
    });

    if (!inputParsed.success) {
      for (const issue of inputParsed.error.issues) {
        ctx.addIssue({
          code: "custom",
          path: issue.path,
          message: issue.message,
        });
      }
      return z.NEVER;
    }

    if (ctx.issues.length > 0) {
      return z.NEVER;
    }

    return {
      ...inputParsed.data,
      files,
    };
  });

function mapFeedbackRepoError(err: FeedbackRepoError): ActionError {
  switch (err.code) {
    case "FEEDBACK_INVALID":
      return new ActionError("VALIDATION");
    case "FORBIDDEN":
      return new ActionError("FORBIDDEN");
    case "BUSINESS_NOT_FOUND":
      return new ActionError("NOT_FOUND");
    case "RATE_LIMITED":
      return new ActionError("RATE_LIMITED");
    case "INTERNAL_ERROR":
    default:
      return new ActionError("INTERNAL");
  }
}

/**
 * Submits beta feedback from either the storefront (anonymous) or signed-in manager shell.
 * Validates the FormData payload with shared Zod schemas, enforces the 20/hour per-IP rate
 * limit before calling the repository, persists the row via `FeedbackRepository.submit`, and
 * uploads each WebP screenshot using the per-request server client.
 */
export const submitFeedbackAction = defineAction(
  "submitFeedback",
  { auth: "public", input: feedbackFormDataSchema },
  async ({ input }): Promise<SubmitFeedbackActionData> => {
    if (!isBetaMode()) {
      throw new ActionError("FORBIDDEN");
    }

    let businessId: string;
    if (input.surface === "manager") {
      const session = await getManagerSession();
      if (!session) {
        throw new ActionError("FORBIDDEN");
      }
      businessId = session.user.businessId;
    } else {
      businessId = getStorefrontBusinessId();
    }

    const clientIp = await readClientIp();
    if (
      !getGlobalRateLimiter().check(
        `feedback-ip:${clientIp ?? "unknown"}`,
        FEEDBACK_IP_RATE_LIMIT_MAX_PER_HOUR,
        FEEDBACK.RATE_LIMIT_WINDOW_MS,
      ).allowed
    ) {
      logAntiAbuseRejection({ reason: "feedback_rate_limit_ip", ip: clientIp });
      throw new ActionError("RATE_LIMITED");
    }

    const env = getServerEnv();
    const requestHeaders = await headers();
    const userAgent = sanitizeOptionalHeader(
      requestHeaders.get("user-agent"),
      FEEDBACK.USER_AGENT_MAX_LENGTH,
    );
    const release = sanitizeOptionalHeader(env.VERCEL_GIT_COMMIT_SHA, FEEDBACK.RELEASE_MAX_LENGTH);

    const supabase = env.DATA_SOURCE === "supabase" ? await createClient() : null;
    const repos = supabase ? getRepositories("supabase", async () => supabase) : getRepositories();

    let result: SubmitFeedbackResult;
    try {
      result = await repos.feedback.submit({
        businessId,
        surface: input.surface,
        path: input.path,
        locale: input.locale,
        theme: input.theme,
        viewport: input.viewport,
        userAgent,
        release,
        message: input.message,
        attachmentCount: input.files.length,
      });
    } catch (err) {
      if (err instanceof FeedbackRepoError) {
        throw mapFeedbackRepoError(err);
      }
      throw err;
    }

    let failedAttachmentCount = 0;
    if (supabase && result.attachmentPaths.length > 0) {
      for (const [index, attachmentPath] of result.attachmentPaths.entries()) {
        const file = input.files[index];
        if (!file) {
          failedAttachmentCount += 1;
          continue;
        }
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          await uploadFeedbackAttachment(supabase, attachmentPath, bytes, "image/webp");
        } catch (err) {
          failedAttachmentCount += 1;
          logEvent("warn", "feedback_attachment_upload_failed", {
            feedbackId: result.feedbackId,
            index,
            errorName: err instanceof Error ? err.name : typeof err,
          });
        }
      }
    }

    return {
      feedbackId: result.feedbackId,
      attachmentPaths: result.attachmentPaths,
      failedAttachmentCount,
    };
  },
);
