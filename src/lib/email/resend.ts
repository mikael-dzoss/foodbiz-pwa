import "server-only";

import { z } from "zod";
import { getServerEnv } from "@/config/env";
import {
  invitationEmailSchema,
  sanitizeInvitationHeaderText,
  type InvitationShareInput,
} from "@/domain/invitations";
import { logEvent } from "@/lib/log";
import { buildInvitationEmailContent } from "./invitation-template";

export { buildInvitationEmailContent, escapeHtml } from "./invitation-template";
export type { InvitationEmailContent } from "./invitation-template";

export const RESEND_API_URL = "https://api.resend.com/emails";
export const INVITATION_EMAIL_FROM = "FoodBiz <foodbiz-no-reply@mail.mg-portal.net>";
export const RESEND_TIMEOUT_MS = 8_000;

export type EmailSendErrorCode =
  | "EMAIL_DISABLED"
  | "EMAIL_TIMEOUT"
  | "EMAIL_PROVIDER_ERROR"
  | "EMAIL_NETWORK_ERROR";

/** Typed email transport error with fixed, user-safe messages (never leaks raw provider output). */
export class EmailSendError extends Error {
  readonly code: EmailSendErrorCode;

  constructor(code: EmailSendErrorCode, message: string) {
    super(message);
    this.name = "EmailSendError";
    this.code = code;
  }
}

export interface SendResendEmailInput {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

export interface SendResendEmailOptions {
  readonly fetchFn?: typeof fetch;
  readonly timeoutMs?: number;
  readonly apiKey?: string;
}

const resendResponseSchema = z.object({
  id: z.string().min(1),
});

/**
 * Returns whether opt-in invitation email sending is enabled on the server (`RESEND_API_KEY` set).
 * Read in Server Components/loaders and passed down as a serializable boolean prop to hide UI (#522).
 */
export function isInvitationEmailEnabled(): boolean {
  return Boolean(getServerEnv().RESEND_API_KEY);
}

/**
 * Sends a single transactional email via the Resend HTTP API using plain `fetch` (no SDK).
 * Applies an `AbortController` timeout and never logs or forwards raw provider payloads,
 * API keys, recipient emails, or invitation tokens.
 */
export async function sendResendEmail(
  input: SendResendEmailInput,
  options: SendResendEmailOptions = {},
): Promise<{ readonly id: string }> {
  const rawKey = options.apiKey !== undefined ? options.apiKey : getServerEnv().RESEND_API_KEY;
  const apiKey = rawKey?.trim();
  if (!apiKey) {
    throw new EmailSendError("EMAIL_DISABLED", "Invitation email sending is not enabled.");
  }

  const recipient = invitationEmailSchema.parse(input.to);
  const subject = sanitizeInvitationHeaderText(input.subject);
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? RESEND_TIMEOUT_MS;

  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException("Resend request timed out", "TimeoutError"));
  }, timeoutMs);

  let response: Response;
  try {
    response = await fetchFn(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        from: INVITATION_EMAIL_FROM,
        to: [recipient],
        subject,
        text: input.text,
        html: input.html,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut || (err instanceof DOMException && err.name === "TimeoutError")) {
      logEvent("error", "resend_email_timeout", { timeoutMs });
      throw new EmailSendError("EMAIL_TIMEOUT", "Invitation email request timed out.");
    }
    logEvent("error", "resend_email_network_error", {
      errorName: err instanceof Error ? err.name : typeof err,
    });
    throw new EmailSendError("EMAIL_NETWORK_ERROR", "Unable to send invitation email.");
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    logEvent("error", "resend_email_failed", { status: response.status });
    throw new EmailSendError("EMAIL_PROVIDER_ERROR", "Unable to send invitation email.");
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    logEvent("error", "resend_email_invalid_response", { status: response.status });
    throw new EmailSendError("EMAIL_PROVIDER_ERROR", "Unable to send invitation email.");
  }

  const parsed = resendResponseSchema.safeParse(payload);
  if (!parsed.success) {
    logEvent("error", "resend_email_invalid_response", { status: response.status });
    throw new EmailSendError("EMAIL_PROVIDER_ERROR", "Unable to send invitation email.");
  }

  return { id: parsed.data.id };
}

/** Renders the EN/FR invitation template and sends it via Resend. */
export async function sendInvitationEmail(
  input: InvitationShareInput,
  options: SendResendEmailOptions = {},
): Promise<{ readonly id: string }> {
  const content = buildInvitationEmailContent(input);
  return sendResendEmail(
    {
      to: input.email,
      subject: content.subject,
      text: content.text,
      html: content.html,
    },
    options,
  );
}
