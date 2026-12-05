"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import {
  INITIAL_PASSWORD_ACTION_STATE,
  MANAGER_PASSWORD_MAX_LENGTH,
  type PasswordActionState,
} from "@/domain/auth-password";
import { DEFAULT_LOCALE, getDictionary, type SupportedLocale } from "@/domain/i18n";
import { Alert, Button, Field, Input } from "@/components/ui";
import { signInWithPasswordAction } from "@/features/auth/password-actions";
import { LoginNextInput } from "./login-error-banner";
import { PasswordField } from "./password-field";
import {
  buildPasswordResetHref,
  mapAuthErrorCode,
  mapPasswordFieldError,
} from "./password-ui-helpers";

export interface PasswordSignInFormProps {
  locale?: SupportedLocale;
  next?: string;
  action?: (prev: PasswordActionState, formData: FormData) => Promise<PasswordActionState>;
}

/** Email + password sign-in form for managers, alongside Google OAuth on `/manage/login`. */
export function PasswordSignInForm({
  locale = DEFAULT_LOCALE,
  next,
  action = signInWithPasswordAction,
}: PasswordSignInFormProps) {
  const dict = getDictionary(locale);
  const [state, formAction, pending] = useActionState(action, INITIAL_PASSWORD_ACTION_STATE);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const errorBannerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state.status === "error") {
      errorBannerRef.current?.focus();
    }
  }, [state]);

  const emailError =
    state.status === "error"
      ? mapPasswordFieldError(state.fieldErrors?.email, dict.auth)
      : undefined;
  const passwordError =
    state.status === "error"
      ? mapPasswordFieldError(state.fieldErrors?.password, dict.auth)
      : undefined;
  const bannerMessage = state.status === "error" ? mapAuthErrorCode(state.error, dict.auth) : null;

  return (
    <form action={formAction} noValidate className="space-y-4" data-testid="password-sign-in-form">
      <LoginNextInput next={next} />

      <Field
        label={dict.auth.emailLabel}
        error={emailError}
        announceError={false}
        data-testid="password-sign-in-email-field"
      >
        <Input
          name="email"
          type="email"
          autoComplete="username"
          inputMode="email"
          placeholder={dict.auth.emailPlaceholder}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          readOnly={pending}
          required
          data-testid="password-sign-in-email"
        />
      </Field>

      <PasswordField
        name="password"
        label={dict.auth.passwordLabel}
        value={password}
        onChange={setPassword}
        autoComplete="current-password"
        error={passwordError}
        maxLength={MANAGER_PASSWORD_MAX_LENGTH}
        readOnly={pending}
        required
        toggleLabel={dict.auth.showPassword}
        inputTestId="password-sign-in-password"
        toggleTestId="password-sign-in-toggle-visibility"
        fieldTestId="password-sign-in-password-field"
      />

      <div>
        <Link
          href={buildPasswordResetHref(next)}
          data-testid="link-forgot-password"
          className="text-primary focus-visible:ring-ring -ml-1 inline-flex min-h-11 items-center rounded-md px-1 text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          {dict.auth.forgotOrAddPassword}
        </Link>
      </div>

      {bannerMessage && (
        <Alert tone="error" ref={errorBannerRef} tabIndex={-1} data-testid="password-sign-in-error">
          {bannerMessage}
        </Alert>
      )}

      <Button
        type="submit"
        disabled={pending}
        loading={pending}
        data-testid="password-sign-in-submit"
        className="w-full"
      >
        {pending ? dict.auth.signInPending : dict.auth.signInSubmit}
      </Button>
    </form>
  );
}
