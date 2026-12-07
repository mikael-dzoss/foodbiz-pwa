"use server";

import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { z } from "zod";
import { getServerEnv, type DataSource } from "@/config/env";
import {
  MOCK_AUTH_COOKIE_NAME,
  MOCK_PASSWORD_RESET_CODE,
  inviteCreatePasswordSchema,
  inviteVerifyCodeSchema,
  managerPasswordSchema,
  requestPasswordCodeSchema,
  resetPasswordWithCodeSchema,
  sanitizeManagerRedirectPath,
  signInWithPasswordSchema,
  type AuthErrorCode,
  type PasswordActionField,
  type PasswordActionState,
  type PasswordFieldErrors,
} from "@/domain/auth";
import {
  INVITATION,
  INVITE_TOKEN_COOKIE_NAME,
  invitationTokenSchema,
  type InvitationPreview,
} from "@/domain/invitations";
import {
  hashIdentifier,
  logAntiAbuseRejection,
  type AntiAbuseRejectionEvent,
} from "@/lib/anti-abuse-log";
import {
  buildClearInviteCookieOptions,
  previewInvitationByToken,
  processInviteCookieOnSignIn,
} from "@/features/auth/accept-invitation";
import { getManagerSession } from "@/lib/auth";
import { logEvent } from "@/lib/log";
import { getGlobalRateLimiter } from "@/lib/rate-limiter";
import { getMockRepositories } from "@/lib/repositories/mock";
import { readClientIp } from "@/lib/request/client-ip";
import { createClient } from "@/lib/supabase/server";

export type { PasswordActionField, PasswordActionState, PasswordFieldErrors };

const AUTH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const SIGN_IN_MAX_ATTEMPTS = 5;
const CODE_REQUEST_MAX_ATTEMPTS = 3;
const CODE_VERIFY_MAX_ATTEMPTS = 5;
const MOCK_SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

const PASSWORD_ACTION_FIELDS = new Set<string>(["email", "password", "confirm", "code"]);

interface AuthLikeError {
  readonly status?: number;
  readonly code?: string;
  readonly name?: string;
}

function isPasswordActionField(key: string): key is PasswordActionField {
  return PASSWORD_ACTION_FIELDS.has(key);
}

function readFormString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function readOptionalFormString(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  return typeof value === "string" ? value : undefined;
}

function toPasswordFieldErrors(
  issues: readonly z.core.$ZodIssue[],
  fallbackField?: PasswordActionField,
): PasswordFieldErrors {
  const collected: Partial<Record<PasswordActionField, string[]>> = {};
  for (const issue of issues) {
    const rawKey = issue.path.length > 0 ? String(issue.path[0]) : fallbackField;
    if (!rawKey || !isPasswordActionField(rawKey)) continue;
    const prev = collected[rawKey] ?? [];
    collected[rawKey] = [...prev, issue.message];
  }
  return collected;
}

function isMockAuthEnabled(dataSource: DataSource): boolean {
  if (dataSource !== "mock") {
    return false;
  }
  if (process.env.NODE_ENV === "production" || process.env.APP_ENV === "production") {
    throw new Error("Mock sign-in cannot be enabled in production");
  }
  return true;
}

async function setMockSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(MOCK_AUTH_COOKIE_NAME, "active", {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    maxAge: MOCK_SESSION_MAX_AGE_SECONDS,
  });
}

function isSupabaseRateLimitError(error: AuthLikeError): boolean {
  return (
    error.status === 429 ||
    error.code === "over_email_send_rate_limit" ||
    error.code === "over_request_rate_limit"
  );
}

function isWeakPasswordError(error: AuthLikeError): boolean {
  return error.code === "weak_password" || error.name === "AuthWeakPasswordError";
}

function pickResetValidationError(fieldErrors: PasswordFieldErrors): AuthErrorCode {
  if (fieldErrors.code) return "invalid_code";
  if (fieldErrors.password || fieldErrors.confirm) return "weak_password";
  return "invalid_credentials";
}

async function completeAuthenticatedSignIn(
  supabase: Awaited<ReturnType<typeof createClient>>,
  redirectToPath: string,
): Promise<never> {
  // Accept a pending team invitation before the access check.
  const cookieStore = await cookies();
  const inviteError = await processInviteCookieOnSignIn({
    supabase,
    rawToken: cookieStore.get(INVITE_TOKEN_COOKIE_NAME)?.value,
    clearCookie: () =>
      cookieStore.set(INVITE_TOKEN_COOKIE_NAME, "", buildClearInviteCookieOptions()),
  });
  if (inviteError) {
    redirect(`/manage/login?error=${inviteError}`);
  }

  const session = await getManagerSession();
  if (!session) {
    // Never leave a non-member signed in.
    await supabase.auth.signOut();
    redirect("/manage/login?error=no_access");
  }

  redirect(redirectToPath);
}

/**
 * Signs in a manager with email and password.
 * Any Supabase auth failure maps to `invalid_credentials` to prevent account enumeration.
 */
export async function signInWithPasswordAction(
  _prev: PasswordActionState,
  formData: FormData,
): Promise<PasswordActionState> {
  const env = getServerEnv();
  const useMock = isMockAuthEnabled(env.DATA_SOURCE);

  const parsed = signInWithPasswordSchema.safeParse({
    email: readFormString(formData, "email"),
    password: readFormString(formData, "password"),
    next: readOptionalFormString(formData, "next"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      error: "invalid_credentials",
      fieldErrors: toPasswordFieldErrors(parsed.error.issues),
    };
  }

  const { email, password, next } = parsed.data;
  const safeNext = sanitizeManagerRedirectPath(next);
  const clientIp = await readClientIp();
  const limiter = getGlobalRateLimiter();

  if (
    !limiter.check(
      `auth-signin-ip:${clientIp ?? "unknown"}`,
      SIGN_IN_MAX_ATTEMPTS,
      AUTH_RATE_LIMIT_WINDOW_MS,
    ).allowed
  ) {
    logAntiAbuseRejection({ reason: "auth_signin_rate_limit_ip", ip: clientIp, email });
    return { status: "error", error: "rate_limited" };
  }

  if (
    !limiter.check(`auth-signin-email:${email}`, SIGN_IN_MAX_ATTEMPTS, AUTH_RATE_LIMIT_WINDOW_MS)
      .allowed
  ) {
    logAntiAbuseRejection({ reason: "auth_signin_rate_limit_email", ip: clientIp, email });
    return { status: "error", error: "rate_limited" };
  }

  if (useMock) {
    const passwordCheck = managerPasswordSchema.safeParse(password);
    if (!passwordCheck.success) {
      return {
        status: "error",
        error: "invalid_credentials",
        fieldErrors: toPasswordFieldErrors(passwordCheck.error.issues, "password"),
      };
    }
    await setMockSessionCookie();
    redirect(safeNext);
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    return { status: "error", error: "invalid_credentials" };
  }

  return completeAuthenticatedSignIn(supabase, safeNext);
}

/**
 * Requests a 6-digit password set/reset OTP via email.
 * Always returns `{ status: "code_sent", email }` once email syntax is valid to prevent enumeration.
 */
export async function requestPasswordCodeAction(
  _prev: PasswordActionState,
  formData: FormData,
): Promise<PasswordActionState> {
  const env = getServerEnv();
  const useMock = isMockAuthEnabled(env.DATA_SOURCE);

  const parsed = requestPasswordCodeSchema.safeParse({
    email: readFormString(formData, "email"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      error: "invalid_credentials",
      fieldErrors: toPasswordFieldErrors(parsed.error.issues),
    };
  }

  const { email } = parsed.data;
  const clientIp = await readClientIp();
  const limiter = getGlobalRateLimiter();

  if (
    !limiter.check(
      `auth-code-req-ip:${clientIp ?? "unknown"}`,
      CODE_REQUEST_MAX_ATTEMPTS,
      AUTH_RATE_LIMIT_WINDOW_MS,
    ).allowed
  ) {
    logAntiAbuseRejection({ reason: "auth_code_request_rate_limit_ip", ip: clientIp, email });
    return { status: "code_sent", email };
  }

  if (
    !limiter.check(
      `auth-code-req-email:${email}`,
      CODE_REQUEST_MAX_ATTEMPTS,
      AUTH_RATE_LIMIT_WINDOW_MS,
    ).allowed
  ) {
    logAntiAbuseRejection({ reason: "auth_code_request_rate_limit_email", ip: clientIp, email });
    return { status: "code_sent", email };
  }

  if (useMock) {
    return { status: "code_sent", email };
  }

  const supabase = await createClient();
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    if (error && !isSupabaseRateLimitError(error)) {
      logEvent("warn", "auth_password_code_request_failed", {
        emailHash: hashIdentifier(email),
        status: error.status,
        code: error.code,
      });
    }
  } catch (err) {
    logEvent("error", "auth_password_code_request_error", {
      emailHash: hashIdentifier(email),
      errorName: err instanceof Error ? err.name : typeof err,
    });
  }

  return { status: "code_sent", email };
}

/**
 * Verifies a 6-digit recovery OTP, sets the new password, accepts any pending invitation cookie,
 * confirms manager membership, and redirects to `/manage` (non-members are signed out and
 * redirected to `no_access`).
 */
export async function resetPasswordWithCodeAction(
  _prev: PasswordActionState,
  formData: FormData,
): Promise<PasswordActionState> {
  const env = getServerEnv();
  const useMock = isMockAuthEnabled(env.DATA_SOURCE);

  const parsed = resetPasswordWithCodeSchema.safeParse({
    email: readFormString(formData, "email"),
    code: readFormString(formData, "code"),
    password: readFormString(formData, "password"),
    confirm: readFormString(formData, "confirm"),
  });

  if (!parsed.success) {
    const fieldErrors = toPasswordFieldErrors(parsed.error.issues);
    return {
      status: "error",
      error: pickResetValidationError(fieldErrors),
      fieldErrors,
    };
  }

  const { email, code, password } = parsed.data;
  const clientIp = await readClientIp();
  const limiter = getGlobalRateLimiter();

  if (
    !limiter.check(
      `auth-code-verify-email:${email}`,
      CODE_VERIFY_MAX_ATTEMPTS,
      AUTH_RATE_LIMIT_WINDOW_MS,
    ).allowed
  ) {
    logAntiAbuseRejection({ reason: "auth_code_verify_rate_limit_email", ip: clientIp, email });
    return { status: "error", error: "rate_limited" };
  }

  if (useMock) {
    if (code !== MOCK_PASSWORD_RESET_CODE) {
      return { status: "error", error: "invalid_code" };
    }
    await setMockSessionCookie();
    redirect("/manage");
  }

  const supabase = await createClient();
  const { error: verifyError } = await supabase.auth.verifyOtp({
    email,
    token: code,
    type: "recovery",
  });

  if (verifyError) {
    return { status: "error", error: "invalid_code" };
  }

  // The OTP is consumed now. A recovery session may change the password without the current one,
  // so it must not outlive a failed update: sign out on every failure path, including a throw.
  let updateError: Awaited<ReturnType<typeof supabase.auth.updateUser>>["error"];
  try {
    ({ error: updateError } = await supabase.auth.updateUser({ password }));
  } catch (thrown) {
    await supabase.auth.signOut();
    throw thrown;
  }

  if (updateError) {
    await supabase.auth.signOut();
    if (isWeakPasswordError(updateError)) {
      return { status: "error", error: "weak_password" };
    }
    logEvent("error", "auth_password_update_failed", {
      emailHash: hashIdentifier(email),
      status: updateError.status,
      code: updateError.code,
    });
    return { status: "error", error: "auth_failed" };
  }

  return completeAuthenticatedSignIn(supabase, "/manage");
}

function hashTokenKey(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function isExistingAccountSignUpError(error: AuthLikeError): boolean {
  return error.code === "user_already_exists" || error.code === "email_exists";
}

function isObfuscatedExistingAccountUser(
  user: { readonly identities?: readonly unknown[] | null } | null | undefined,
): boolean {
  return Boolean(user && (!user.identities || user.identities.length === 0));
}

function checkInviteLimit(input: {
  readonly key: string;
  readonly max: number;
  readonly windowMs: number;
  readonly reason: AntiAbuseRejectionEvent["reason"];
  readonly ip: string | null;
  readonly email?: string;
}): boolean {
  const allowed = getGlobalRateLimiter().check(input.key, input.max, input.windowMs).allowed;
  if (!allowed) {
    logAntiAbuseRejection({ reason: input.reason, ip: input.ip, email: input.email });
  }
  return allowed;
}

async function resolvePendingInvitationFromCookie(): Promise<
  | { readonly ok: true; readonly token: string; readonly preview: InvitationPreview }
  | { readonly ok: false }
> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(INVITE_TOKEN_COOKIE_NAME)?.value;
  const parsedToken = invitationTokenSchema.safeParse(rawToken);
  if (!parsedToken.success) {
    return { ok: false };
  }
  const preview = await previewInvitationByToken(parsedToken.data);
  if (!preview) {
    return { ok: false };
  }
  return { ok: true, token: parsedToken.data, preview };
}

/**
 * Creates a password account for an invited visitor using ONLY the email derived server-side from
 * the httpOnly invite cookie, then triggers Supabase's 6-digit signup confirmation email (#523).
 */
export async function inviteSignUpAction(
  _prev: PasswordActionState,
  formData: FormData,
): Promise<PasswordActionState> {
  const env = getServerEnv();
  const useMock = isMockAuthEnabled(env.DATA_SOURCE);

  const parsed = inviteCreatePasswordSchema.safeParse({
    password: readFormString(formData, "password"),
    confirm: readFormString(formData, "confirm"),
  });

  if (!parsed.success) {
    const fieldErrors = toPasswordFieldErrors(parsed.error.issues);
    return {
      status: "error",
      error: pickResetValidationError(fieldErrors),
      fieldErrors,
    };
  }

  const clientIp = await readClientIp();
  if (
    clientIp !== null &&
    !checkInviteLimit({
      key: `invite-signup-ip:${clientIp}`,
      max: INVITATION.SIGNUP_RATE_LIMIT_IP_MAX_REQUESTS,
      windowMs: INVITATION.SIGNUP_RATE_LIMIT_WINDOW_MS,
      reason: "invite_signup_rate_limit_ip",
      ip: clientIp,
    })
  ) {
    return { status: "error", error: "rate_limited" };
  }

  const resolved = await resolvePendingInvitationFromCookie();
  if (!resolved.ok) {
    return { status: "error", error: "invitation_invalid" };
  }

  const { token, preview } = resolved;
  const email = preview.email;
  const tokenKey = hashTokenKey(token);

  if (
    !checkInviteLimit({
      key: `invite-signup-token:${tokenKey}`,
      max: INVITATION.SIGNUP_RATE_LIMIT_TOKEN_MAX_REQUESTS,
      windowMs: INVITATION.SIGNUP_RATE_LIMIT_WINDOW_MS,
      reason: "invite_signup_rate_limit_token",
      ip: clientIp,
      email,
    })
  ) {
    return { status: "error", error: "rate_limited" };
  }

  if (useMock) {
    if (getMockRepositories().hasMockAuthAccount(email)) {
      return { status: "error", error: "account_already_exists" };
    }
    return { status: "code_sent", email };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password: parsed.data.password,
  });

  if (error) {
    if (isExistingAccountSignUpError(error)) {
      return { status: "error", error: "account_already_exists" };
    }
    if (isSupabaseRateLimitError(error)) {
      return { status: "error", error: "rate_limited" };
    }
    if (isWeakPasswordError(error)) {
      return { status: "error", error: "weak_password" };
    }
    if (error.status === 403) {
      return { status: "error", error: "invitation_invalid" };
    }
    logEvent("warn", "auth_invite_signup_failed", {
      emailHash: hashIdentifier(email),
      status: error.status,
      code: error.code,
    });
    return { status: "error", error: "auth_failed" };
  }

  if (isObfuscatedExistingAccountUser(data.user)) {
    return { status: "error", error: "account_already_exists" };
  }

  return { status: "code_sent", email };
}

/**
 * Resends the 6-digit signup confirmation OTP to the email derived server-side from the invite cookie.
 */
export async function resendInviteSignupCodeAction(
  _prev: PasswordActionState,
  _formData: FormData,
): Promise<PasswordActionState> {
  const env = getServerEnv();
  const useMock = isMockAuthEnabled(env.DATA_SOURCE);

  const clientIp = await readClientIp();
  if (
    clientIp !== null &&
    !checkInviteLimit({
      key: `invite-resend-ip:${clientIp}`,
      max: INVITATION.RESEND_RATE_LIMIT_IP_MAX_REQUESTS,
      windowMs: INVITATION.SIGNUP_RATE_LIMIT_WINDOW_MS,
      reason: "invite_resend_rate_limit_ip",
      ip: clientIp,
    })
  ) {
    return { status: "error", error: "rate_limited" };
  }

  const resolved = await resolvePendingInvitationFromCookie();
  if (!resolved.ok) {
    return { status: "error", error: "invitation_invalid" };
  }

  const { token, preview } = resolved;
  const email = preview.email;
  const tokenKey = hashTokenKey(token);

  if (
    !checkInviteLimit({
      key: `invite-resend-token:${tokenKey}`,
      max: INVITATION.RESEND_RATE_LIMIT_TOKEN_MAX_REQUESTS,
      windowMs: INVITATION.SIGNUP_RATE_LIMIT_WINDOW_MS,
      reason: "invite_resend_rate_limit_token",
      ip: clientIp,
      email,
    })
  ) {
    return { status: "error", error: "rate_limited" };
  }

  if (useMock) {
    if (getMockRepositories().hasMockAuthAccount(email)) {
      return { status: "error", error: "account_already_exists" };
    }
    return { status: "code_sent", email };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email,
  });

  if (error) {
    if (isSupabaseRateLimitError(error)) {
      return { status: "error", error: "rate_limited" };
    }
    logEvent("warn", "auth_invite_resend_failed", {
      emailHash: hashIdentifier(email),
      status: error.status,
      code: error.code,
    });
    return { status: "error", error: "auth_failed" };
  }

  return { status: "code_sent", email };
}

/**
 * Verifies the 6-digit signup confirmation OTP (`type: "signup"`), accepts the pending invitation
 * from the httpOnly invite cookie, verifies manager membership, and redirects to `/manage`.
 */
export async function verifyInviteSignupCodeAction(
  _prev: PasswordActionState,
  formData: FormData,
): Promise<PasswordActionState> {
  const env = getServerEnv();
  const useMock = isMockAuthEnabled(env.DATA_SOURCE);

  const parsed = inviteVerifyCodeSchema.safeParse({
    code: readFormString(formData, "code"),
  });

  if (!parsed.success) {
    const fieldErrors = toPasswordFieldErrors(parsed.error.issues, "code");
    return {
      status: "error",
      error: "invalid_code",
      fieldErrors,
    };
  }

  const clientIp = await readClientIp();
  if (
    clientIp !== null &&
    !checkInviteLimit({
      key: `invite-verify-ip:${clientIp}`,
      max: INVITATION.VERIFY_RATE_LIMIT_IP_MAX_REQUESTS,
      windowMs: INVITATION.SIGNUP_RATE_LIMIT_WINDOW_MS,
      reason: "invite_verify_rate_limit_ip",
      ip: clientIp,
    })
  ) {
    return { status: "error", error: "rate_limited" };
  }

  const resolved = await resolvePendingInvitationFromCookie();
  if (!resolved.ok) {
    return { status: "error", error: "invitation_invalid" };
  }

  const { token, preview } = resolved;
  const email = preview.email;
  const tokenKey = hashTokenKey(token);

  if (
    !checkInviteLimit({
      key: `invite-verify-token:${tokenKey}`,
      max: INVITATION.VERIFY_RATE_LIMIT_TOKEN_MAX_REQUESTS,
      windowMs: INVITATION.SIGNUP_RATE_LIMIT_WINDOW_MS,
      reason: "invite_verify_rate_limit_token",
      ip: clientIp,
      email,
    })
  ) {
    return { status: "error", error: "rate_limited" };
  }

  if (useMock) {
    if (parsed.data.code !== MOCK_PASSWORD_RESET_CODE) {
      return { status: "error", error: "invalid_code" };
    }
    const mockRepos = getMockRepositories();
    await mockRepos.acceptInvitationByToken(token);
    mockRepos.registerMockAuthAccount(email);
    const cookieStore = await cookies();
    cookieStore.set(INVITE_TOKEN_COOKIE_NAME, "", buildClearInviteCookieOptions());
    await setMockSessionCookie();
    redirect("/manage");
  }

  const supabase = await createClient();
  const { error: verifyError } = await supabase.auth.verifyOtp({
    email,
    token: parsed.data.code,
    type: "signup",
  });

  if (verifyError) {
    if (isSupabaseRateLimitError(verifyError)) {
      return { status: "error", error: "rate_limited" };
    }
    return { status: "error", error: "invalid_code" };
  }

  return completeAuthenticatedSignIn(supabase, "/manage");
}
