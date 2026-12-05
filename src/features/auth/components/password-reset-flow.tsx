"use client";

import Link from "next/link";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, Check, X } from "lucide-react";
import {
  INITIAL_PASSWORD_ACTION_STATE,
  MANAGER_PASSWORD_MAX_LENGTH,
  PASSWORD_CODE_LENGTH,
  passwordRuleChecks,
  type PasswordActionState,
} from "@/domain/auth-password";
import { DEFAULT_LOCALE, getDictionary, interpolate, type SupportedLocale } from "@/domain/i18n";
import { Alert, Button, Field, Input } from "@/components/ui";
import {
  requestPasswordCodeAction,
  resetPasswordWithCodeAction,
} from "@/features/auth/password-actions";
import { cn } from "@/lib/utils";
import { AuthPageShell } from "./auth-page-shell";
import { PasswordField } from "./password-field";
import {
  RESEND_COOLDOWN_SECONDS,
  buildLoginHref,
  mapAuthErrorCode,
  mapPasswordFieldError,
} from "./password-ui-helpers";

export interface PasswordResetFlowProps {
  locale?: SupportedLocale;
  next?: string;
  requestAction?: (prev: PasswordActionState, formData: FormData) => Promise<PasswordActionState>;
  resetAction?: (prev: PasswordActionState, formData: FormData) => Promise<PasswordActionState>;
}

/**
 * Two-step password set/reset flow via emailed 6-digit OTP (`/manage/login/password`).
 * Step 1 stays strictly neutral about account existence; step 2 verifies the code and sets the new password.
 */
export function PasswordResetFlow({
  locale = DEFAULT_LOCALE,
  next,
  requestAction = requestPasswordCodeAction,
  resetAction = resetPasswordWithCodeAction,
}: PasswordResetFlowProps) {
  const dict = getDictionary(locale);
  const t = dict.auth.passwordReset;
  const checklistId = useId();

  const [requestState, requestFormAction, requestPending] = useActionState(
    requestAction,
    INITIAL_PASSWORD_ACTION_STATE,
  );
  const [resetState, resetFormAction, resetPending] = useActionState(
    resetAction,
    INITIAL_PASSWORD_ACTION_STATE,
  );

  const [backFromState, setBackFromState] = useState<PasswordActionState | null>(null);
  const [dismissedResetState, setDismissedResetState] = useState<PasswordActionState | null>(null);
  const [countdown, setCountdown] = useState<{
    forState: PasswordActionState;
    remaining: number;
  } | null>(null);

  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const emailInputRef = useRef<HTMLInputElement>(null);
  const step1ErrorRef = useRef<HTMLDivElement>(null);
  const step2HeadingRef = useRef<HTMLHeadingElement>(null);
  const step2ErrorRef = useRef<HTMLDivElement>(null);

  const isStep2 = requestState.status === "code_sent" && backFromState !== requestState;
  const sentEmail = requestState.status === "code_sent" ? requestState.email : email;
  const activeResetState =
    dismissedResetState === resetState ? INITIAL_PASSWORD_ACTION_STATE : resetState;
  const resendSecondsLeft = !isStep2
    ? 0
    : countdown?.forState === requestState
      ? countdown.remaining
      : RESEND_COOLDOWN_SECONDS;

  useEffect(() => {
    if (!isStep2 && requestState.status === "error") {
      step1ErrorRef.current?.focus();
    }
  }, [isStep2, requestState]);

  useEffect(() => {
    if (isStep2 && requestState.status === "code_sent") {
      step2HeadingRef.current?.focus();
    }
  }, [isStep2, requestState]);

  useEffect(() => {
    if (isStep2 && activeResetState.status === "error") {
      step2ErrorRef.current?.focus();
    }
  }, [isStep2, activeResetState]);

  useEffect(() => {
    if (!isStep2 || requestState.status !== "code_sent") return;
    let remaining = RESEND_COOLDOWN_SECONDS;
    const intervalId = window.setInterval(() => {
      remaining -= 1;
      setCountdown({ forState: requestState, remaining: Math.max(0, remaining) });
      if (remaining <= 0) {
        window.clearInterval(intervalId);
      }
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [isStep2, requestState]);

  const handleUseAnotherEmail = () => {
    setBackFromState(requestState);
    setDismissedResetState(resetState);
    setCode("");
    setNewPassword("");
    setConfirmPassword("");
    requestAnimationFrame(() => emailInputRef.current?.focus());
  };

  const step1EmailError =
    requestState.status === "error"
      ? mapPasswordFieldError(requestState.fieldErrors?.email, dict.auth)
      : undefined;
  const step1BannerMessage =
    requestState.status === "error"
      ? (step1EmailError ?? mapAuthErrorCode(requestState.error, dict.auth))
      : null;

  const step2FieldErrors =
    activeResetState.status === "error" ? activeResetState.fieldErrors : undefined;
  const step2EmailError = mapPasswordFieldError(step2FieldErrors?.email, dict.auth);
  const step2CodeError = mapPasswordFieldError(step2FieldErrors?.code, dict.auth);
  const step2PasswordError = mapPasswordFieldError(step2FieldErrors?.password, dict.auth);
  const step2ConfirmError = mapPasswordFieldError(step2FieldErrors?.confirm, dict.auth);
  const step2BannerMessage =
    activeResetState.status === "error"
      ? activeResetState.error === "invalid_credentials" && step2EmailError
        ? step2EmailError
        : mapAuthErrorCode(activeResetState.error, dict.auth)
      : null;

  const rules = passwordRuleChecks(newPassword);
  const allRulesMet = rules.length && rules.lower && rules.upper && rules.digit && rules.symbol;
  const checklistSummary =
    newPassword.length === 0 ? "" : allRulesMet ? t.checklistComplete : t.checklistIncomplete;

  const ruleItems = [
    { key: "length", label: t.rules.length, met: rules.length },
    { key: "lower", label: t.rules.lower, met: rules.lower },
    { key: "upper", label: t.rules.upper, met: rules.upper },
    { key: "digit", label: t.rules.digit, met: rules.digit },
    { key: "symbol", label: t.rules.symbol, met: rules.symbol },
  ] as const;

  const loginHref = buildLoginHref(next);

  return (
    <AuthPageShell
      pageHeading={t.pageHeading}
      skipToContentLabel={dict.nav.skipToContent}
      portalBadge={dict.login.portalBadge}
      footer={dict.login.footer}
    >
      {!isStep2 ? (
        <div className="space-y-5" data-testid="password-reset-step1">
          <div>
            <h3 className="text-title-sm text-foreground">{t.step1Title}</h3>
            <p className="text-muted-foreground mt-1 text-sm leading-snug">{t.step1Intro}</p>
          </div>

          <form
            action={requestFormAction}
            noValidate
            className="space-y-4"
            data-testid="password-reset-request-form"
          >
            <Field
              label={dict.auth.emailLabel}
              error={step1EmailError}
              announceError={false}
              data-testid="password-reset-email-field"
            >
              <Input
                ref={emailInputRef}
                name="email"
                type="email"
                autoComplete="username"
                inputMode="email"
                placeholder={dict.auth.emailPlaceholder}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                readOnly={requestPending}
                required
                data-testid="password-reset-email"
              />
            </Field>

            {step1BannerMessage && (
              <Alert
                tone="error"
                ref={step1ErrorRef}
                tabIndex={-1}
                data-testid="password-reset-step1-error"
              >
                {step1BannerMessage}
              </Alert>
            )}

            <Button
              type="submit"
              disabled={requestPending}
              loading={requestPending}
              data-testid="password-reset-send-code"
              className="w-full"
            >
              {requestPending ? t.sendingCode : t.sendCode}
            </Button>
          </form>
        </div>
      ) : (
        <div className="space-y-5" data-testid="password-reset-step2">
          <div>
            <h3
              ref={step2HeadingRef}
              tabIndex={-1}
              className="text-title-sm text-foreground focus:outline-none"
              data-testid="password-reset-step2-heading"
            >
              {t.step2Title}
            </h3>
          </div>

          <Alert tone="info" role="none" data-testid="password-reset-code-sent-notice">
            {t.codeSentNotice}
          </Alert>

          <div className="bg-muted/40 border-border flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2">
            <div className="min-w-0">
              <p className="text-label-sm text-muted-foreground">{t.emailDisplayLabel}</p>
              <p
                className="text-body-sm text-foreground font-medium break-all"
                data-testid="password-reset-sent-email"
              >
                {sentEmail}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleUseAnotherEmail}
              disabled={requestPending || resetPending}
              data-testid="password-reset-change-email"
              className="text-primary shrink-0"
            >
              {t.useAnotherEmail}
            </Button>
          </div>

          <form
            action={resetFormAction}
            noValidate
            className="space-y-4"
            data-testid="password-reset-verify-form"
          >
            <input type="hidden" name="email" value={sentEmail} />

            <Field
              label={t.codeLabel}
              error={step2CodeError}
              announceError={false}
              data-testid="password-reset-code-field"
            >
              <Input
                name="code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={PASSWORD_CODE_LENGTH}
                pattern="\d{6}"
                placeholder={t.codePlaceholder}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                readOnly={resetPending}
                required
                className="tracking-widest tabular-nums"
                data-testid="password-reset-code"
              />
            </Field>

            <PasswordField
              name="password"
              label={t.newPasswordLabel}
              value={newPassword}
              onChange={setNewPassword}
              autoComplete="new-password"
              error={step2PasswordError}
              describedBy={checklistId}
              maxLength={MANAGER_PASSWORD_MAX_LENGTH}
              readOnly={resetPending}
              required
              toggleLabel={dict.auth.showPassword}
              inputTestId="password-reset-new-password"
              toggleTestId="password-reset-toggle-new-password"
              fieldTestId="password-reset-new-password-field"
            />

            <div id={checklistId} className="bg-muted/40 border-border rounded-md border p-3">
              <p className="text-label-sm text-foreground mb-2">{t.checklistLabel}</p>
              <p
                aria-live="polite"
                aria-atomic="true"
                className="sr-only"
                data-testid="password-rules-live-summary"
              >
                {checklistSummary}
              </p>
              <ul className="space-y-1.5" data-testid="password-rules-checklist">
                {ruleItems.map((rule) => (
                  <li
                    key={rule.key}
                    data-testid={`password-rule-${rule.key}`}
                    data-met={String(rule.met)}
                    className={cn(
                      "text-body-sm flex items-center justify-between gap-2",
                      rule.met ? "text-primary" : "text-muted-foreground",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {rule.met ? (
                        <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                      ) : (
                        <X className="h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>{rule.label}</span>
                    </span>
                    <span className="text-label-sm shrink-0">
                      {rule.met ? t.ruleMet : t.ruleMissing}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <PasswordField
              name="confirm"
              label={t.confirmPasswordLabel}
              value={confirmPassword}
              onChange={setConfirmPassword}
              autoComplete="new-password"
              error={step2ConfirmError}
              maxLength={MANAGER_PASSWORD_MAX_LENGTH}
              readOnly={resetPending}
              required
              toggleLabel={dict.auth.showConfirmPassword}
              inputTestId="password-reset-confirm-password"
              toggleTestId="password-reset-toggle-confirm-password"
              fieldTestId="password-reset-confirm-password-field"
            />

            {step2BannerMessage && (
              <Alert
                tone="error"
                ref={step2ErrorRef}
                tabIndex={-1}
                data-testid="password-reset-step2-error"
              >
                {step2BannerMessage}
              </Alert>
            )}

            <Button
              type="submit"
              disabled={resetPending || requestPending}
              loading={resetPending}
              data-testid="password-reset-submit"
              className="w-full"
            >
              {resetPending ? t.settingPassword : t.setPassword}
            </Button>
          </form>

          <form
            action={requestFormAction}
            onSubmit={() => setDismissedResetState(resetState)}
            data-testid="password-reset-resend-form"
          >
            <input type="hidden" name="email" value={sentEmail} />
            <Button
              type="submit"
              variant="outline"
              disabled={resendSecondsLeft > 0 || requestPending || resetPending}
              loading={requestPending}
              data-testid="password-reset-resend"
              className="w-full tabular-nums"
            >
              {requestPending
                ? t.sendingCode
                : resendSecondsLeft > 0
                  ? interpolate(t.resendCodeCountdown, { seconds: resendSecondsLeft })
                  : t.resendCode}
            </Button>
          </form>
        </div>
      )}

      <div className="border-border mt-5 border-t pt-3">
        <Link
          href={loginHref}
          data-testid="link-back-to-login"
          className="text-primary focus-visible:ring-ring -ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t.backToLogin}</span>
        </Link>
      </div>
    </AuthPageShell>
  );
}
