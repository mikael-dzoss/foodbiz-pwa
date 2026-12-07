import { z } from "zod";
import type { AuthErrorCode } from "./auth";

export const MANAGER_PASSWORD_MIN_LENGTH = 12;
export const MANAGER_PASSWORD_MAX_LENGTH = 72;
export const PASSWORD_CODE_LENGTH = 6;
export const MOCK_PASSWORD_RESET_CODE = "000000";

const MANAGER_EMAIL_MAX_LENGTH = 254;

/** Matches Supabase Auth `lower_upper_letters_digits_symbols` ASCII symbol set (excludes whitespace). */
const PASSWORD_SYMBOL_RE = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/;

export interface PasswordRuleChecks {
  readonly length: boolean;
  readonly lower: boolean;
  readonly upper: boolean;
  readonly digit: boolean;
  readonly symbol: boolean;
}

/** Pure rule breakdown mirroring Supabase Auth's password policy for live UI feedback and validation. */
export function passwordRuleChecks(password: string): PasswordRuleChecks {
  return {
    length:
      password.length >= MANAGER_PASSWORD_MIN_LENGTH &&
      password.length <= MANAGER_PASSWORD_MAX_LENGTH,
    lower: /[a-z]/.test(password),
    upper: /[A-Z]/.test(password),
    digit: /[0-9]/.test(password),
    symbol: PASSWORD_SYMBOL_RE.test(password),
  };
}

export const managerEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(MANAGER_EMAIL_MAX_LENGTH, { error: "invalid_email" })
  .pipe(z.email({ error: "invalid_email" }));

export const managerPasswordSchema = z
  .string()
  .min(MANAGER_PASSWORD_MIN_LENGTH, { error: "password_too_short" })
  .max(MANAGER_PASSWORD_MAX_LENGTH, { error: "password_too_long" })
  .refine((pw) => /[a-z]/.test(pw), { error: "password_missing_lower" })
  .refine((pw) => /[A-Z]/.test(pw), { error: "password_missing_upper" })
  .refine((pw) => /[0-9]/.test(pw), { error: "password_missing_digit" })
  .refine((pw) => PASSWORD_SYMBOL_RE.test(pw), { error: "password_missing_symbol" });

export const passwordCodeSchema = z.string().regex(/^\d{6}$/, { error: "invalid_code" });

export const signInWithPasswordSchema = z.object({
  email: managerEmailSchema,
  password: z
    .string()
    .min(1, { error: "password_required" })
    .max(MANAGER_PASSWORD_MAX_LENGTH, { error: "password_too_long" }),
  next: z.string().optional(),
});

export type SignInWithPasswordInput = z.infer<typeof signInWithPasswordSchema>;

export const requestPasswordCodeSchema = z.object({
  email: managerEmailSchema,
});

export type RequestPasswordCodeInput = z.infer<typeof requestPasswordCodeSchema>;

export const resetPasswordWithCodeSchema = z
  .object({
    email: managerEmailSchema,
    code: passwordCodeSchema,
    password: managerPasswordSchema,
    confirm: z.string(),
  })
  .refine((data) => data.password === data.confirm, {
    error: "password_mismatch",
    path: ["confirm"],
  });

export type ResetPasswordWithCodeInput = z.infer<typeof resetPasswordWithCodeSchema>;

export const inviteCreatePasswordSchema = z
  .object({
    password: managerPasswordSchema,
    confirm: z.string(),
  })
  .refine((data) => data.password === data.confirm, {
    error: "password_mismatch",
    path: ["confirm"],
  });

export type InviteCreatePasswordInput = z.infer<typeof inviteCreatePasswordSchema>;

export const inviteVerifyCodeSchema = z.object({
  code: passwordCodeSchema,
});

export type InviteVerifyCodeInput = z.infer<typeof inviteVerifyCodeSchema>;

export type PasswordActionField = "email" | "password" | "confirm" | "code";

export type PasswordFieldErrors = Partial<Record<PasswordActionField, readonly string[]>>;

/** Discriminated union returned by password auth Server Actions for React `useActionState`. */
export type PasswordActionState =
  | { readonly status: "idle" }
  | { readonly status: "code_sent"; readonly email: string }
  | {
      readonly status: "error";
      readonly error: AuthErrorCode;
      readonly fieldErrors?: PasswordFieldErrors;
    };

export const INITIAL_PASSWORD_ACTION_STATE: PasswordActionState = { status: "idle" };
