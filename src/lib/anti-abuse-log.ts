import { createHmac, randomBytes } from "node:crypto";

// Random per-process salt: hashes cannot be brute-forced back to IPs/phone numbers,
// and are only correlatable within one server process lifetime.
const PROCESS_SALT = randomBytes(32);

/**
 * Salted HMAC-SHA256 (truncated to 16 hex chars) used to anonymize identifiers
 * (IPs, phone numbers) before logging.
 */
export function hashIdentifier(val: string): string {
  return createHmac("sha256", PROCESS_SALT).update(val).digest("hex").slice(0, 16);
}

export interface AntiAbuseRejectionEvent {
  readonly reason:
    | "honeypot"
    | "rate_limit_ip"
    | "rate_limit_phone"
    | "max_line_quantity"
    | "max_order_quantity"
    | "lookup_rate_limit_ip"
    | "lookup_rate_limit_phone"
    | "auth_signin_rate_limit_ip"
    | "auth_signin_rate_limit_email"
    | "auth_code_request_rate_limit_ip"
    | "auth_code_request_rate_limit_email"
    | "auth_code_verify_rate_limit_email"
    | "invitation_email_rate_limit_user"
    | "feedback_rate_limit_ip"
    | "invite_lookup_rate_limit_ip"
    | "invite_signup_rate_limit_ip"
    | "invite_signup_rate_limit_token"
    | "invite_resend_rate_limit_ip"
    | "invite_resend_rate_limit_token"
    | "invite_verify_rate_limit_ip"
    | "invite_verify_rate_limit_token"
    | "analytics_rate_limit_ip";
  readonly ip?: string | null;
  readonly phone?: string | null;
  readonly email?: string | null;
  readonly details?: Record<string, unknown>;
}

/**
 * Structured anti-abuse logger ensuring zero personal data (PII) is logged.
 * IP addresses, phone numbers and email addresses are strictly hashed.
 */
export function logAntiAbuseRejection(event: AntiAbuseRejectionEvent): void {
  const ipHash = event.ip ? hashIdentifier(event.ip) : undefined;
  const phoneHash = event.phone ? hashIdentifier(event.phone) : undefined;
  const normalizedEmail = event.email?.trim().toLowerCase();
  const emailHash = normalizedEmail ? hashIdentifier(normalizedEmail) : undefined;

  console.warn("[anti-abuse] rejection", {
    reason: event.reason,
    ipHash,
    phoneHash,
    emailHash,
    details: event.details,
    timestamp: new Date().toISOString(),
  });
}
