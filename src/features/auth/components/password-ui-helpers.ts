import { authErrorCodeSchema, type AuthErrorCode } from "@/domain/auth";
import type { AuthDictionary } from "@/domain/i18n";

export const RESEND_COOLDOWN_SECONDS = 60;

export function resolveAuthErrorCode(code: string | null | undefined): AuthErrorCode {
  const parsed = authErrorCodeSchema.safeParse(code);
  return parsed.success ? parsed.data : "auth_failed";
}

/** Maps a server auth error code to a safe localized message, falling back to `auth_failed`. */
export function mapAuthErrorCode(
  code: string | null | undefined,
  authDict: AuthDictionary,
): string {
  return authDict.errors[resolveAuthErrorCode(code)];
}

/** Maps the first machine validation code for a field to a localized message. */
export function mapPasswordFieldError(
  codes: readonly string[] | undefined,
  authDict: AuthDictionary,
): string | undefined {
  const code = codes?.[0];
  if (!code) return undefined;
  if (Object.hasOwn(authDict.fieldErrors, code)) {
    return authDict.fieldErrors[code as keyof AuthDictionary["fieldErrors"]];
  }
  return authDict.fieldErrors.fallback;
}

export function buildPasswordResetHref(next?: string | null): string {
  return next
    ? `/manage/login/password?next=${encodeURIComponent(next)}`
    : "/manage/login/password";
}

export function buildLoginHref(next?: string | null): string {
  return next ? `/manage/login?next=${encodeURIComponent(next)}` : "/manage/login";
}
