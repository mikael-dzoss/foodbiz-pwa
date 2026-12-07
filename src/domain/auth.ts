import { z } from "zod";
import { isoDateTimeSchema, uuidSchema } from "./common";
import { businessMemberRoleSchema, type BusinessMemberRole } from "./business";

export const MOCK_AUTH_COOKIE_NAME = "foodbiz_mock_session";

export const authErrorCodeSchema = z.enum([
  "cancelled",
  "denied",
  "no_access",
  "auth_failed",
  "invalid_credentials",
  "rate_limited",
  "invalid_code",
  "weak_password",
  "invitation_invalid",
  "invitation_expired",
  "invitation_email_mismatch",
  "invitation_already_member",
  "account_already_exists",
]);

export type AuthErrorCode = z.infer<typeof authErrorCodeSchema>;

/**
 * Normalizes OAuth error and description into a known AuthErrorCode or null.
 */
export function normalizeAuthErrorCode(
  error?: string | null,
  errorDescription?: string | null,
): AuthErrorCode | null {
  const err = error?.trim().toLowerCase() ?? "";
  const desc = errorDescription?.trim().toLowerCase() ?? "";

  if (!err && !desc) {
    return null;
  }

  if (
    err === "cancelled" ||
    err === "user_cancelled" ||
    desc === "cancelled" ||
    desc === "user_cancelled" ||
    (err === "access_denied" && desc.includes("cancel")) ||
    desc.includes("cancel")
  ) {
    return "cancelled";
  }

  if (err === "denied" || err === "access_denied") {
    return "denied";
  }

  if (err === "no_access" || err === "forbidden" || err === "unauthorized") {
    return "no_access";
  }

  return "auth_failed";
}

/**
 * Sanitizes manager redirect path preventing open redirects and login loops.
 */
export function sanitizeManagerRedirectPath(
  nextPath?: string | null,
  fallback = "/manage",
): string {
  if (!nextPath || typeof nextPath !== "string") {
    return fallback;
  }

  // Reject any control characters in input
  if (/[\x00-\x1F\x7F]/.test(nextPath)) {
    return fallback;
  }

  const trimmed = nextPath.trim();

  // Must strictly be /manage or start with /manage/
  if (trimmed !== "/manage" && !trimmed.startsWith("/manage/")) {
    return fallback;
  }

  if (
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.includes("\\") ||
    trimmed.startsWith("/manage/login") ||
    trimmed === "/manage/invite" ||
    trimmed.startsWith("/manage/invite/")
  ) {
    return fallback;
  }

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) || trimmed.includes("://")) {
    return fallback;
  }

  // Reject traversal segments (both raw and URL-encoded)
  let decoded: string;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    return fallback;
  }

  if (
    decoded.includes("..") ||
    (decoded !== "/manage" && !decoded.startsWith("/manage/")) ||
    decoded.startsWith("/manage/login") ||
    decoded === "/manage/invite" ||
    decoded.startsWith("/manage/invite/") ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(decoded) ||
    decoded.includes("://") ||
    decoded.includes("\\")
  ) {
    return fallback;
  }

  return trimmed;
}

/** Code of `OwnerRequiredError`; Server Actions map it to their `FORBIDDEN` result code. */
export const ACTION_FORBIDDEN_CODE = "FORBIDDEN" as const;

/**
 * "Owner-only" actions: payment identifiers and payment-method settings, the business slug,
 * every hard delete, refunds and GDPR guest erasure. Enforced by the database (RLS and a trigger)
 * and by the Server Actions; the UI only reflects it.
 */
export function isOwnerRole(role: BusinessMemberRole): boolean {
  return role === "owner";
}

/**
 * "Manager-or-owner" actions: catalog edits (products other than stock, categories, images),
 * expenses (read and write), business profile, settings and collection points. `staff` is
 * ops-only (orders, customers, product stock and own profile/onboarding). Enforced by the
 * database (RLS and trigger) and by the Server Actions; the UI reflects it.
 */
export function isManagerOrOwnerRole(role: BusinessMemberRole): boolean {
  return role === "owner" || role === "manager";
}

/** Thrown by a repository when the acting member is not an owner (database `OWNER_REQUIRED`). */
export class OwnerRequiredError extends Error {
  readonly code = ACTION_FORBIDDEN_CODE;

  constructor(message = "Owner access required") {
    super(message);
    this.name = "OwnerRequiredError";
  }
}

/** Thrown by a repository when the acting member is `staff` (database `MANAGER_REQUIRED`). */
export class ManagerRequiredError extends Error {
  readonly code = ACTION_FORBIDDEN_CODE;

  constructor(message = "Manager or owner access required") {
    super(message);
    this.name = "ManagerRequiredError";
  }
}

export const managerUserSchema = z.object({
  id: uuidSchema,
  email: z.email(),
  name: z.string().trim().min(1),
  role: businessMemberRoleSchema,
  businessId: uuidSchema,
  avatarUrl: z.string().trim().min(1).nullable().default(null),
});

export type ManagerUser = z.infer<typeof managerUserSchema>;

export const managerBusinessSummarySchema = z.object({
  id: uuidSchema,
  name: z.string().trim().min(1),
  slug: z.string().trim().min(1),
  currency: z.literal("EUR").default("EUR"),
});

export type ManagerBusinessSummary = z.infer<typeof managerBusinessSummarySchema>;

export const managerSessionSchema = z.object({
  user: managerUserSchema,
  business: managerBusinessSummarySchema,
  expiresAt: isoDateTimeSchema.nullable(),
  loginSessionKey: z.string().trim().min(1),
});

export type ManagerSession = z.infer<typeof managerSessionSchema>;

export const MOCK_MANAGER_SESSION: ManagerSession = {
  user: {
    id: "00000000-0000-4000-8000-000000000002",
    email: "manager@example.com",
    name: "Marie Dupont",
    role: "owner",
    businessId: "11111111-1111-4111-8111-111111111111",
    avatarUrl: null,
  },
  business: {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Les Saveurs du Continent",
    slug: "les-saveurs-du-continent",
    currency: "EUR",
  },
  expiresAt: "2099-01-01T00:00:00.000Z",
  loginSessionKey: "mock-manager-login",
};

export * from "./auth-password";
