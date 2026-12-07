import { z } from "zod";
import type { AuthErrorCode } from "./auth";
import type { BusinessMemberRole } from "./business";
import { isoDateTimeSchema, uuidSchema } from "./common";
import { formatDate } from "./formatting";
import { supportedLocaleSchema, type SupportedLocale } from "./i18n/types";
import { DEFAULT_TIMEZONE } from "./timezone";

export const INVITABLE_MEMBER_ROLES = ["manager", "staff"] as const;

/**
 * Team invitation validation, expiry, and rate-limit constants (#520, epic #518).
 * Keep in sync with `supabase/migrations/20260101000050_business_invitations.sql`.
 */
export const INVITATION = {
  TTL_DAYS: 7,
  TTL_MS: 7 * 24 * 60 * 60 * 1000,
  TOKEN_BYTES: 32,
  TOKEN_HEX_LENGTH: 64,
  EMAIL_MAX_LENGTH: 254,
  MAX_PENDING_PER_BUSINESS: 50,
  EMAIL_RATE_LIMIT_BUSINESS_MAX_PER_DAY: 10,
  EMAIL_RATE_LIMIT_WINDOW_MS: 24 * 60 * 60 * 1000,
  EMAIL_RATE_LIMIT_USER_MAX_PER_HOUR: 20,
  EMAIL_RATE_LIMIT_USER_WINDOW_MS: 60 * 60 * 1000,
  LOOKUP_RATE_LIMIT_IP_MAX_REQUESTS: 20,
  LOOKUP_RATE_LIMIT_IP_WINDOW_MS: 15 * 60 * 1000,
  INVITE_PATH_PREFIX: "/manage/invite/",
  ACCEPT_PATH: "/manage/invite/accept",
  SIGNUP_RATE_LIMIT_WINDOW_MS: 15 * 60 * 1000,
  SIGNUP_RATE_LIMIT_IP_MAX_REQUESTS: 10,
  SIGNUP_RATE_LIMIT_TOKEN_MAX_REQUESTS: 5,
  VERIFY_RATE_LIMIT_IP_MAX_REQUESTS: 10,
  VERIFY_RATE_LIMIT_TOKEN_MAX_REQUESTS: 5,
  RESEND_RATE_LIMIT_IP_MAX_REQUESTS: 5,
  RESEND_RATE_LIMIT_TOKEN_MAX_REQUESTS: 3,
} as const;

export const INVITE_TOKEN_COOKIE_NAME = "foodbiz_invite_token";
export const INVITE_TOKEN_COOKIE_MAX_AGE_SECONDS = 30 * 60;

const PUBLIC_INVITE_TOKEN_PATH_RE = /^\/manage\/invite\/[0-9a-f]{64}$/;

/**
 * Only `/manage/invite/accept` and `/manage/invite/<64 lowercase hex>` bypass proxy auth checks
 * (#521, #523); malformed or unrecognized `/manage/invite/*` subpaths still require auth.
 */
export function isPublicInvitePath(pathname: string): boolean {
  return pathname === INVITATION.ACCEPT_PATH || PUBLIC_INVITE_TOKEN_PATH_RE.test(pathname);
}

/** Stable domain sub-codes attached to `ActionFailure.reason` for UI copy mapping (#522). */
export const INVITATION_ACTION_REASONS = {
  INVALID: "INVITATION_INVALID",
  NOT_FOUND: "INVITATION_NOT_FOUND",
  MEMBER_EXISTS: "INVITATION_MEMBER_EXISTS",
  NOT_PENDING: "INVITATION_NOT_PENDING",
  LIMIT: "INVITATION_LIMIT",
  RATE_LIMITED: "RATE_LIMITED",
  EMAIL_DISABLED: "EMAIL_DISABLED",
  EMAIL_SEND_FAILED: "EMAIL_SEND_FAILED",
  OWNER_REQUIRED: "OWNER_REQUIRED",
  MANAGER_REQUIRED: "MANAGER_REQUIRED",
  SITE_URL_MISSING: "SITE_URL_MISSING",
} as const;

export type InvitationActionReason =
  (typeof INVITATION_ACTION_REASONS)[keyof typeof INVITATION_ACTION_REASONS];

const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F-\u009F]/;

export const invitableMemberRoleSchema = z.enum(INVITABLE_MEMBER_ROLES);
export type InvitableMemberRole = z.infer<typeof invitableMemberRoleSchema>;

/**
 * Returns whether a member with `actorRole` may invite or manage invitations for `targetRole`.
 * Owners invite/manage `manager` and `staff`; managers invite/manage `staff` only; staff cannot invite.
 */
export function canInviteRole(
  actorRole: BusinessMemberRole,
  targetRole: InvitableMemberRole,
): boolean {
  if (actorRole === "owner") return true;
  if (actorRole === "manager") return targetRole === "staff";
  return false;
}

/** Trims and lower-cases an email address to match `business_invitations.email` normalization. */
export function normalizeInvitationEmail(email: string): string {
  return email.trim().toLowerCase();
}

export const invitationEmailSchema = z
  .string()
  .refine((value) => !CONTROL_CHARS_REGEX.test(value), "Invalid email address")
  .trim()
  .toLowerCase()
  .max(INVITATION.EMAIL_MAX_LENGTH, "Email address is too long")
  .pipe(z.email("Invalid email address"));

/** 32 CSPRNG bytes encoded as 64 lowercase hexadecimal characters. */
export const invitationTokenSchema = z.string().regex(/^[0-9a-f]{64}$/, "Invalid invitation token");

/** Safe invitation projection (`token_hash` is never selected or exposed). */
export const businessInvitationSchema = z.object({
  id: uuidSchema,
  businessId: uuidSchema,
  email: invitationEmailSchema,
  role: invitableMemberRoleSchema,
  invitedBy: uuidSchema.nullable(),
  lastSentBy: uuidSchema.nullable(),
  lastSentAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
  expiresAt: isoDateTimeSchema,
  acceptedAt: isoDateTimeSchema.nullable(),
  acceptedBy: uuidSchema.nullable(),
  revokedAt: isoDateTimeSchema.nullable(),
});
export type BusinessInvitation = z.infer<typeof businessInvitationSchema>;

export type BusinessInvitationStatus = "pending" | "expired" | "accepted" | "revoked";

/** Computes the current lifecycle state of an invitation at `now`. */
export function getInvitationStatus(
  invitation: Pick<BusinessInvitation, "acceptedAt" | "revokedAt" | "expiresAt">,
  now: Date = new Date(),
): BusinessInvitationStatus {
  if (invitation.acceptedAt !== null) return "accepted";
  if (invitation.revokedAt !== null) return "revoked";
  if (Date.parse(invitation.expiresAt) <= now.getTime()) return "expired";
  return "pending";
}

export const createInvitationRepoInputSchema = z.object({
  email: invitationEmailSchema,
  role: invitableMemberRoleSchema,
});
export type CreateInvitationRepoInput = z.input<typeof createInvitationRepoInputSchema>;
export type ParsedCreateInvitationRepoInput = z.infer<typeof createInvitationRepoInputSchema>;

export const createInvitationInputSchema = z.object({
  email: invitationEmailSchema,
  role: invitableMemberRoleSchema,
  locale: supportedLocaleSchema.optional(),
});
export type CreateInvitationInput = z.input<typeof createInvitationInputSchema>;

export const reshareInvitationInputSchema = z.object({
  invitationId: uuidSchema,
  locale: supportedLocaleSchema.optional(),
});
export type ReshareInvitationInput = z.input<typeof reshareInvitationInputSchema>;

export const sendInvitationEmailInputSchema = z.object({
  invitationId: uuidSchema,
  locale: supportedLocaleSchema.optional(),
});
export type SendInvitationEmailInput = z.input<typeof sendInvitationEmailInputSchema>;

export const revokeInvitationInputSchema = z.object({
  invitationId: uuidSchema,
});
export type RevokeInvitationInput = z.input<typeof revokeInvitationInputSchema>;

export const createdInvitationResultSchema = z.object({
  invitationId: uuidSchema,
  token: invitationTokenSchema,
  expiresAt: isoDateTimeSchema,
});
export type CreatedInvitationResult = z.infer<typeof createdInvitationResultSchema>;

export const rotatedInvitationResultSchema = z.object({
  token: invitationTokenSchema,
  expiresAt: isoDateTimeSchema,
});
export type RotatedInvitationResult = z.infer<typeof rotatedInvitationResultSchema>;

export const rotatedInvitationForEmailResultSchema = z.object({
  invitationId: uuidSchema,
  businessId: uuidSchema,
  email: invitationEmailSchema,
  role: invitableMemberRoleSchema,
  token: invitationTokenSchema,
  expiresAt: isoDateTimeSchema,
});
export type RotatedInvitationForEmailResult = z.infer<typeof rotatedInvitationForEmailResultSchema>;

export type InvitationRepoErrorCode =
  | "INVITATION_INVALID"
  | "INVITATION_NOT_FOUND"
  | "INVITATION_MEMBER_EXISTS"
  | "INVITATION_NOT_PENDING"
  | "INVITATION_LIMIT"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR";

/** Public token-gated invitation preview (`preview_business_invitation` RPC; never exposes `token_hash`). */
export const invitationPreviewSchema = z.object({
  email: invitationEmailSchema,
  role: invitableMemberRoleSchema,
  businessName: z.string().trim().min(1),
  expiresAt: isoDateTimeSchema,
});
export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;

/** Typed repository error for team invitation operations with client-safe messages. */
export class InvitationRepoError extends Error {
  readonly code: InvitationRepoErrorCode;

  constructor(message: string, code: InvitationRepoErrorCode = "INTERNAL_ERROR") {
    super(message);
    this.name = "InvitationRepoError";
    this.code = code;
  }
}

export interface InvitationShareInput {
  readonly businessName: string;
  readonly email: string;
  readonly role: InvitableMemberRole;
  readonly link: string;
  readonly expiresAt: string;
  readonly locale: SupportedLocale;
  readonly timeZone?: string;
  readonly inviterName?: string | null;
}

export interface InvitationSharePayload {
  /** Plain single-use invitation link (`<origin>/manage/invite/<token>`). */
  readonly link: string;
  /** Single-line localized subject/title for Web Share API and email headers. */
  readonly subject: string;
  /** Localized share message naming the business, role, sign-in address, expiry and link. */
  readonly message: string;
  /** Generic WhatsApp share URL (`https://wa.me/?text=<encoded message>`). */
  readonly whatsappUrl: string;
  /** Prefilled RFC 6068 `mailto:` URL addressed to the invitee. */
  readonly mailtoUrl: string;
}

const ROLE_LABELS: Record<SupportedLocale, Record<InvitableMemberRole, string>> = {
  en: {
    manager: "manager",
    staff: "staff member",
  },
  fr: {
    manager: "gérant",
    staff: "membre du personnel",
  },
};

/** Strips C0/C1 control characters (including CR/LF) and collapses whitespace for single-line fields. */
export function sanitizeInvitationHeaderText(value: string): string {
  return value
    .replace(/[\u0000-\u001F\u007F-\u009F]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Returns the localized role label for share messages and invitation emails. */
export function formatInvitationRoleLabel(
  role: InvitableMemberRole,
  locale: SupportedLocale,
): string {
  return ROLE_LABELS[locale][role];
}

/** Validates an http/https site origin and builds `<origin>/manage/invite/<token>`. */
export function buildInvitationLink(siteOrigin: string, token: string): string {
  const trimmed = siteOrigin.trim();
  const parsed = new URL(trimmed);
  if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.origin === "null") {
    throw new Error("Invitation site origin must use http or https");
  }
  const validToken = invitationTokenSchema.parse(token);
  return `${parsed.origin}${INVITATION.INVITE_PATH_PREFIX}${validToken}`;
}

/** Builds a header-safe localized subject line for sharing or emailing an invitation. */
export function buildInvitationShareSubject(businessName: string, locale: SupportedLocale): string {
  const safeBusiness = sanitizeInvitationHeaderText(businessName);
  return locale === "fr"
    ? `Vous êtes invité(e) à rejoindre ${safeBusiness} sur FoodBiz`
    : `You're invited to join ${safeBusiness} on FoodBiz`;
}

/**
 * Builds the localized share message text naming the business, assigned role,
 * exact email address to sign in with, 7-day expiry date and single-use link.
 */
export function buildInvitationShareMessage({
  businessName,
  email,
  role,
  link,
  expiresAt,
  locale,
  timeZone = DEFAULT_TIMEZONE,
  inviterName,
}: InvitationShareInput): string {
  const safeBusiness = sanitizeInvitationHeaderText(businessName);
  const safeInviter = inviterName ? sanitizeInvitationHeaderText(inviterName) : "";
  const normalizedEmail = normalizeInvitationEmail(email);
  const roleLabel = formatInvitationRoleLabel(role, locale);
  const expiryLabel = formatDate(expiresAt, timeZone, locale, "long");

  if (locale === "fr") {
    const intro = safeInviter
      ? `${safeInviter} vous invite à rejoindre ${safeBusiness} sur FoodBiz en tant que ${roleLabel}.`
      : `Vous êtes invité(e) à rejoindre ${safeBusiness} sur FoodBiz en tant que ${roleLabel}.`;
    return [
      intro,
      "",
      `Ouvrez ce lien à usage unique pour accepter l'invitation (valable jusqu'au ${expiryLabel}) :`,
      link,
      "",
      `Connectez-vous avec l'adresse : ${normalizedEmail}`,
    ].join("\n");
  }

  const intro = safeInviter
    ? `${safeInviter} invited you to join ${safeBusiness} on FoodBiz as a ${roleLabel}.`
    : `You're invited to join ${safeBusiness} on FoodBiz as a ${roleLabel}.`;
  return [
    intro,
    "",
    `Open this single-use link to accept (expires ${expiryLabel}):`,
    link,
    "",
    `Sign in with: ${normalizedEmail}`,
  ].join("\n");
}

/** Builds a generic WhatsApp share URL (`https://wa.me/?text=<encoded>`). */
export function buildInvitationWhatsAppUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

/** Builds a prefilled RFC 6068 `mailto:` URL without encoding `@` or `+` in the recipient address. */
export function buildInvitationMailtoUrl(email: string, subject: string, body: string): string {
  const normalized = invitationEmailSchema.parse(email);
  // Percent-encode query/fragment delimiters if present in a quoted local part.
  const safeRecipient = normalized.replace(/[?#&%\s]/g, (ch) => encodeURIComponent(ch));
  const safeSubject = sanitizeInvitationHeaderText(subject);
  return `mailto:${safeRecipient}?subject=${encodeURIComponent(safeSubject)}&body=${encodeURIComponent(body)}`;
}

/** Maps an `accept_business_invitation` RPC error safely to a client AuthErrorCode. */
export function mapAcceptInvitationErrorCode(error: {
  readonly code?: string | null;
  readonly message?: string | null;
}): AuthErrorCode {
  const raw = error.message ?? "";
  const reason = raw.split(":")[0]?.trim() ?? "";

  switch (reason) {
    case "INVITATION_INVALID":
      return "invitation_invalid";
    case "INVITATION_EXPIRED":
      return "invitation_expired";
    case "INVITATION_EMAIL_MISMATCH":
      return "invitation_email_mismatch";
    case "INVITATION_ALREADY_MEMBER":
      return "invitation_already_member";
    case "AUTHENTICATION_REQUIRED":
      return "auth_failed";
    default:
      return error.code === "22023" ? "invitation_invalid" : "auth_failed";
  }
}

/** Builds all share payloads (plain link, subject, message, WhatsApp URL and mailto URL). */
export function buildInvitationSharePayload(input: InvitationShareInput): InvitationSharePayload {
  const subject = buildInvitationShareSubject(input.businessName, input.locale);
  const message = buildInvitationShareMessage(input);
  return {
    link: input.link,
    subject,
    message,
    whatsappUrl: buildInvitationWhatsAppUrl(message),
    mailtoUrl: buildInvitationMailtoUrl(input.email, subject, message),
  };
}
