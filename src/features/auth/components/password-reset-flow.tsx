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
 * Step 1 stays strictly neutral about account existence; step 2 is sticky once a code is sent
 * (cleared only by "Use another email") so a failed resend keeps entered step-2 values intact.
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

  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [lastCodeSentState, setLastCodeSentState] = useState<PasswordActionState | null>(null);
  const [dismissedRequestErrorState, setDismissedRequestErrorState] =
    useState<PasswordActionState | null>(null);
  const [dismissedResetState, setDismissedResetState] = useState<PasswordActionState | null>(null);
  const [countdown, setCountdown] = useState<{
    forState: PasswordActionState;
    remaining: number;
  } | null>(null);

  const [requestState, requestFormAction, requestPending] = useActionState(
    async (prev: PasswordActionState, formData: FormData): Promise<PasswordActionState> => {
      const nextState = await requestAction(prev, formData);
      if (nextState.status === "code_sent") {
        setSentEmail(nextState.email);
        setLastCodeSentState(nextState);
      }
      return nextState;
    },
    INITIAL_PASSWORD_ACTION_STATE,
  );
  const [resetState, resetFormAction, resetPending] = useActionState(
    resetAction,
    INITIAL_PASSWORD_ACTION_STATE,
  );

  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const requestFormRef = useRef<HTMLFormElement>(null);
  const verifyFormRef = useRef<HTMLFormElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const step1ErrorRef = useRef<HTMLDivElement>(null);
  const step2HeadingRef = useRef<HTMLHeadingElement>(null);
  const step2ErrorRef = useRef<HTMLDivElement>(null);
  const resendErrorRef = useRef<HTMLDivElement>(null);

  const isStep2 = sentEmail !== null;
  const activeRequestState =
    dismissedRequestErrorState === requestState ? INITIAL_PASSWORD_ACTION_STATE : requestState;
  const activeResetState =
    dismissedResetState === resetState ? INITIAL_PASSWORD_ACTION_STATE : resetState;
  const resendSecondsLeft =
    !isStep2 || !lastCodeSentState
      ? 0
      : countdown?.forState === lastCodeSentState
        ? countdown.remaining
        : RESEND_COOLDOWN_SECONDS;

  const step1EmailError =
    !isStep2 && activeRequestState.status === "error"
      ? mapPasswordFieldError(activeRequestState.fieldErrors?.email, dict.auth)
      : undefined;
  const step1BannerMessage =
    !isStep2 && activeRequestState.status === "error" && !step1EmailError
      ? mapAuthErrorCode(activeRequestState.error, dict.auth)
      : null;

  const step2FieldErrors =
    isStep2 && activeResetState.status === "error" ? activeResetState.fieldErrors : undefined;
  const step2CodeError = mapPasswordFieldError(step2FieldErrors?.code, dict.auth);
  const step2PasswordError = mapPasswordFieldError(step2FieldErrors?.password, dict.auth);
  const step2ConfirmError = mapPasswordFieldError(step2FieldErrors?.confirm, dict.auth);
  const step2HasVisibleFieldError = Boolean(
    step2CodeError || step2PasswordError || step2ConfirmError,
  );
  const step2BannerMessage =
    isStep2 && activeResetState.status === "error" && !step2HasVisibleFieldError
      ? mapAuthErrorCode(activeResetState.error, dict.auth)
      : null;

  const resendBannerMessage =
    isStep2 && activeRequestState.status === "error"
      ? mapAuthErrorCode(activeRequestState.error, dict.auth)
      : null;

  useEffect(() => {
    if (isStep2 || activeRequestState.status !== "error") return;
    if (step1EmailError) {
      requestFormRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    } else {
      step1ErrorRef.current?.focus();
    }
  }, [isStep2, activeRequestState, step1EmailError]);

  useEffect(() => {
    if (isStep2 && lastCodeSentState) {
      step2HeadingRef.current?.focus();
    }
  }, [isStep2, lastCodeSentState]);

  useEffect(() => {
    if (!isStep2 || activeResetState.status !== "error") return;
    if (step2HasVisibleFieldError) {
      verifyFormRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    } else {
      step2ErrorRef.current?.focus();
    }
  }, [isStep2, activeResetState, step2HasVisibleFieldError]);

  useEffect(() => {
    if (isStep2 && activeRequestState.status === "error") {
      resendErrorRef.current?.focus();
    }
  }, [isStep2, activeRequestState]);

  useEffect(() => {
    if (!isStep2 || !lastCodeSentState) return;
    let remaining = RESEND_COOLDOWN_SECONDS;
    const intervalId = window.setInterval(() => {
      remaining -= 1;
      setCountdown({ forState: lastCodeSentState, remaining: Math.max(0, remaining) });
      if (remaining <= 0) {
        window.clearInterval(intervalId);
      }
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [isStep2, lastCodeSentState]);

  const handleUseAnotherEmail = () => {
    setSentEmail(null);
    setLastCodeSentState(null);
    setDismissedRequestErrorState(requestState);
    setDismissedResetState(resetState);
    setCountdown(null);
    setCode("");
    setNewPassword("");
    setConfirmPassword("");
    requestAnimationFrame(() => emailInputRef.current?.focus());
  };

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
            ref={requestFormRef}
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
            ref={verifyFormRef}
            action={resetFormAction}
            onSubmit={() => setDismissedRequestErrorState(requestState)}
            noValidate
            className="space-y-4"
            data-testid="password-reset-verify-form"
          >
            {/* Visually hidden read-only email lets password managers pair `username` with `new-password`. */}
            <input
              type="email"
              name="email"
              value={sentEmail}
              autoComplete="username"
              readOnly
              tabIndex={-1}
              aria-hidden="true"
              className="sr-only"
              data-testid="password-reset-verify-email"
            />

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

          {resendBannerMessage && (
            <Alert
              tone="error"
              ref={resendErrorRef}
              tabIndex={-1}
              data-testid="password-reset-resend-error"
            >
              {resendBannerMessage}
            </Alert>
          )}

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
