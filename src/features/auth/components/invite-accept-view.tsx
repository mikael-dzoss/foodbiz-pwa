"use client";

import Link from "next/link";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, KeyRound, Lock } from "lucide-react";
import {
  INITIAL_PASSWORD_ACTION_STATE,
  MANAGER_PASSWORD_MAX_LENGTH,
  PASSWORD_CODE_LENGTH,
  type PasswordActionState,
} from "@/domain/auth-password";
import { DEFAULT_LOCALE, getDictionary, interpolate, type SupportedLocale } from "@/domain/i18n";
import { formatInvitationRoleLabel, type InvitableMemberRole } from "@/domain/invitations";
import { Alert, Button, Field, Input } from "@/components/ui";
import { signInWithGoogleAction } from "@/features/auth/actions";
import {
  inviteSignUpAction,
  resendInviteSignupCodeAction,
  verifyInviteSignupCodeAction,
} from "@/features/auth/password-actions";
import { AuthPageShell } from "./auth-page-shell";
import { GoogleLogoIcon } from "./google-logo-icon";
import { PasswordField } from "./password-field";
import { PasswordRulesChecklist } from "./password-rules-checklist";
import {
  RESEND_COOLDOWN_SECONDS,
  mapAuthErrorCode,
  mapPasswordFieldError,
} from "./password-ui-helpers";

export interface InviteAcceptViewProps {
  readonly email: string;
  readonly role: InvitableMemberRole;
  readonly businessName: string;
  readonly locale?: SupportedLocale;
  readonly signUpAction?: (
    prevState: PasswordActionState,
    formData: FormData,
  ) => Promise<PasswordActionState>;
  readonly resendCodeAction?: (
    prevState: PasswordActionState,
    formData: FormData,
  ) => Promise<PasswordActionState>;
  readonly verifyCodeAction?: (
    prevState: PasswordActionState,
    formData: FormData,
  ) => Promise<PasswordActionState>;
  readonly googleSignInAction?: (formData: FormData) => Promise<void>;
}

type InviteFlowStep = "choice" | "create_password";

/**
 * Invited member onboarding UI rendered at `/manage/invite/accept`.
 * Never receives or renders the secret invitation token (which stays in the httpOnly cookie).
 */
export function InviteAcceptView({
  email,
  role,
  businessName,
  locale = DEFAULT_LOCALE,
  signUpAction = inviteSignUpAction,
  resendCodeAction = resendInviteSignupCodeAction,
  verifyCodeAction = verifyInviteSignupCodeAction,
  googleSignInAction = signInWithGoogleAction,
}: InviteAcceptViewProps) {
  const dict = getDictionary(locale);
  const t = dict.auth.inviteAccept;
  const resetDict = dict.auth.passwordReset;
  const roleLabel = formatInvitationRoleLabel(role, locale);
  const checklistId = useId();

  const [step, setStep] = useState<InviteFlowStep>("choice");
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [lastCodeSentState, setLastCodeSentState] = useState<PasswordActionState | null>(null);
  const [dismissedSignUpState, setDismissedSignUpState] = useState<PasswordActionState | null>(
    null,
  );
  const [dismissedVerifyState, setDismissedVerifyState] = useState<PasswordActionState | null>(
    null,
  );
  const [dismissedResendState, setDismissedResendState] = useState<PasswordActionState | null>(
    null,
  );
  const [countdown, setCountdown] = useState<{
    forState: PasswordActionState;
    remaining: number;
  } | null>(null);

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [code, setCode] = useState("");

  const [signUpState, signUpFormAction, signUpPending] = useActionState(
    async (prev: PasswordActionState, formData: FormData): Promise<PasswordActionState> => {
      const nextState = await signUpAction(prev, formData);
      if (nextState.status === "code_sent") {
        setSentEmail(nextState.email);
        setLastCodeSentState(nextState);
      }
      return nextState;
    },
    INITIAL_PASSWORD_ACTION_STATE,
  );

  const [resendState, resendFormAction, resendPending] = useActionState(
    async (prev: PasswordActionState, formData: FormData): Promise<PasswordActionState> => {
      const nextState = await resendCodeAction(prev, formData);
      if (nextState.status === "code_sent") {
        setLastCodeSentState(nextState);
      }
      return nextState;
    },
    INITIAL_PASSWORD_ACTION_STATE,
  );

  const [verifyState, verifyFormAction, verifyPending] = useActionState(
    verifyCodeAction,
    INITIAL_PASSWORD_ACTION_STATE,
  );

  const signUpFormRef = useRef<HTMLFormElement>(null);
  const verifyFormRef = useRef<HTMLFormElement>(null);
  const passwordHeadingRef = useRef<HTMLHeadingElement>(null);
  const verifyHeadingRef = useRef<HTMLHeadingElement>(null);
  const signUpErrorRef = useRef<HTMLDivElement>(null);
  const accountExistsAlertRef = useRef<HTMLDivElement>(null);
  const verifyErrorRef = useRef<HTMLDivElement>(null);
  const resendErrorRef = useRef<HTMLDivElement>(null);
  const shouldFocusCreateHeadingRef = useRef(false);

  const isVerifyStep = sentEmail !== null;
  const activeSignUpState =
    dismissedSignUpState === signUpState ? INITIAL_PASSWORD_ACTION_STATE : signUpState;
  const activeVerifyState =
    dismissedVerifyState === verifyState ? INITIAL_PASSWORD_ACTION_STATE : verifyState;
  const activeResendState =
    dismissedResendState === resendState ? INITIAL_PASSWORD_ACTION_STATE : resendState;

  const resendSecondsLeft =
    !isVerifyStep || !lastCodeSentState
      ? 0
      : countdown?.forState === lastCodeSentState
        ? countdown.remaining
        : RESEND_COOLDOWN_SECONDS;

  const signUpFieldErrors =
    !isVerifyStep && activeSignUpState.status === "error"
      ? activeSignUpState.fieldErrors
      : undefined;
  const signUpPasswordError = mapPasswordFieldError(signUpFieldErrors?.password, dict.auth);
  const signUpConfirmError = mapPasswordFieldError(signUpFieldErrors?.confirm, dict.auth);
  const signUpHasFieldError = Boolean(signUpPasswordError || signUpConfirmError);
  const isAccountExistsError =
    !isVerifyStep &&
    activeSignUpState.status === "error" &&
    activeSignUpState.error === "account_already_exists";
  const signUpBannerMessage =
    !isVerifyStep &&
    activeSignUpState.status === "error" &&
    !signUpHasFieldError &&
    !isAccountExistsError
      ? mapAuthErrorCode(activeSignUpState.error, dict.auth)
      : null;

  const verifyFieldErrors =
    isVerifyStep && activeVerifyState.status === "error"
      ? activeVerifyState.fieldErrors
      : undefined;
  const verifyCodeError = mapPasswordFieldError(verifyFieldErrors?.code, dict.auth);
  const verifyBannerMessage =
    isVerifyStep && activeVerifyState.status === "error" && !verifyCodeError
      ? mapAuthErrorCode(activeVerifyState.error, dict.auth)
      : null;

  const resendBannerMessage =
    isVerifyStep && activeResendState.status === "error"
      ? mapAuthErrorCode(activeResendState.error, dict.auth)
      : null;

  useEffect(() => {
    if (step === "create_password" && !isVerifyStep && shouldFocusCreateHeadingRef.current) {
      shouldFocusCreateHeadingRef.current = false;
      passwordHeadingRef.current?.focus();
    }
  }, [step, isVerifyStep]);

  useEffect(() => {
    if (isVerifyStep && lastCodeSentState) {
      verifyHeadingRef.current?.focus();
    }
  }, [isVerifyStep, lastCodeSentState]);

  useEffect(() => {
    if (step !== "create_password" || isVerifyStep || activeSignUpState.status !== "error") return;
    if (signUpHasFieldError) {
      signUpFormRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    } else if (isAccountExistsError) {
      accountExistsAlertRef.current?.focus();
    } else {
      signUpErrorRef.current?.focus();
    }
  }, [step, isVerifyStep, activeSignUpState, signUpHasFieldError, isAccountExistsError]);

  useEffect(() => {
    if (!isVerifyStep || activeVerifyState.status !== "error") return;
    if (verifyCodeError) {
      verifyFormRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    } else {
      verifyErrorRef.current?.focus();
    }
  }, [isVerifyStep, activeVerifyState, verifyCodeError]);

  useEffect(() => {
    if (isVerifyStep && activeResendState.status === "error") {
      resendErrorRef.current?.focus();
    }
  }, [isVerifyStep, activeResendState]);

  useEffect(() => {
    if (!isVerifyStep || !lastCodeSentState) return;
    let remaining = RESEND_COOLDOWN_SECONDS;
    const intervalId = window.setInterval(() => {
      remaining -= 1;
      setCountdown({ forState: lastCodeSentState, remaining: Math.max(0, remaining) });
      if (remaining <= 0) {
        window.clearInterval(intervalId);
      }
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [isVerifyStep, lastCodeSentState]);

  const handleChoosePassword = () => {
    shouldFocusCreateHeadingRef.current = true;
    setDismissedSignUpState(signUpState);
    setStep("create_password");
  };

  const handleBackToChoices = () => {
    setDismissedSignUpState(signUpState);
    setStep("choice");
  };

  return (
    <AuthPageShell
      pageHeading={interpolate(t.pageHeading, { businessName })}
      skipToContentLabel={dict.nav.skipToContent}
      portalBadge={dict.login.portalBadge}
      footer={dict.login.footer}
    >
      {isVerifyStep ? (
        <div className="space-y-5" data-testid="invite-verify-step">
          <div>
            <h3
              ref={verifyHeadingRef}
              tabIndex={-1}
              className="text-title-sm text-foreground focus:outline-none"
              data-testid="invite-verify-heading"
            >
              {t.verifyStepTitle}
            </h3>
          </div>

          <Alert tone="info" role="none" data-testid="invite-code-sent-notice">
            {interpolate(t.codeSentNotice, { email: sentEmail })}
          </Alert>

          <div className="bg-muted/40 border-border rounded-md border px-3 py-2">
            <p className="text-label-sm text-muted-foreground">{t.invitedEmailLabel}</p>
            <p
              className="text-body-sm text-foreground font-medium break-all"
              data-testid="invite-verify-email-display"
            >
              {sentEmail}
            </p>
          </div>

          <form
            ref={verifyFormRef}
            action={verifyFormAction}
            onSubmit={() => setDismissedResendState(resendState)}
            noValidate
            className="space-y-4"
            data-testid="invite-verify-form"
          >
            {/* Visually hidden read-only username helps password managers associate OTP step. */}
            <input
              type="email"
              name="email"
              value={sentEmail}
              autoComplete="username"
              readOnly
              tabIndex={-1}
              aria-hidden="true"
              className="sr-only"
            />

            <Field
              label={resetDict.codeLabel}
              error={verifyCodeError}
              announceError={false}
              data-testid="invite-verify-code-field"
            >
              <Input
                name="code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={PASSWORD_CODE_LENGTH}
                pattern="\d{6}"
                placeholder={resetDict.codePlaceholder}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                readOnly={verifyPending}
                required
                className="tracking-widest tabular-nums"
                data-testid="invite-verify-code"
              />
            </Field>

            {verifyBannerMessage && (
              <Alert
                tone="error"
                ref={verifyErrorRef}
                tabIndex={-1}
                data-testid="invite-verify-error"
              >
                {verifyBannerMessage}
              </Alert>
            )}

            <Button
              type="submit"
              disabled={verifyPending || resendPending}
              loading={verifyPending}
              data-testid="invite-verify-submit"
              className="w-full"
            >
              {verifyPending ? t.verifyingCode : t.verifySubmit}
            </Button>
          </form>

          {resendBannerMessage && (
            <Alert
              tone="error"
              ref={resendErrorRef}
              tabIndex={-1}
              data-testid="invite-resend-error"
            >
              {resendBannerMessage}
            </Alert>
          )}

          <form
            action={resendFormAction}
            onSubmit={() => setDismissedVerifyState(verifyState)}
            data-testid="invite-resend-form"
          >
            <Button
              type="submit"
              variant="outline"
              disabled={resendSecondsLeft > 0 || resendPending || verifyPending}
              loading={resendPending}
              data-testid="invite-resend-btn"
              className="w-full tabular-nums"
            >
              {resendPending
                ? resetDict.sendingCode
                : resendSecondsLeft > 0
                  ? interpolate(resetDict.resendCodeCountdown, { seconds: resendSecondsLeft })
                  : resetDict.resendCode}
            </Button>
          </form>
        </div>
      ) : step === "create_password" ? (
        <div className="space-y-5" data-testid="invite-password-step">
          <div>
            <h3
              ref={passwordHeadingRef}
              tabIndex={-1}
              className="text-title-sm text-foreground focus:outline-none"
              data-testid="invite-password-heading"
            >
              {t.createPasswordTitle}
            </h3>
            <p className="text-muted-foreground mt-1 text-sm leading-snug">
              {t.createPasswordIntro}
            </p>
          </div>

          <form
            ref={signUpFormRef}
            action={signUpFormAction}
            noValidate
            className="space-y-4"
            data-testid="invite-signup-form"
          >
            <Field
              label={dict.auth.emailLabel}
              hint={t.lockedEmailHint}
              data-testid="invite-signup-email-field"
            >
              <Input
                name="email"
                type="email"
                value={email}
                readOnly
                aria-readonly="true"
                autoComplete="username"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="none"
                className="bg-muted/40 text-muted-foreground cursor-not-allowed"
                data-testid="invite-signup-email"
              />
            </Field>

            <PasswordField
              name="password"
              label={t.passwordLabel}
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
              error={signUpPasswordError}
              describedBy={checklistId}
              maxLength={MANAGER_PASSWORD_MAX_LENGTH}
              readOnly={signUpPending}
              required
              toggleLabel={dict.auth.showPassword}
              inputTestId="invite-signup-password"
              toggleTestId="invite-signup-toggle-password"
              fieldTestId="invite-signup-password-field"
            />

            <PasswordRulesChecklist id={checklistId} password={password} copy={resetDict} />

            <PasswordField
              name="confirm"
              label={t.confirmPasswordLabel}
              value={confirmPassword}
              onChange={setConfirmPassword}
              autoComplete="new-password"
              error={signUpConfirmError}
              maxLength={MANAGER_PASSWORD_MAX_LENGTH}
              readOnly={signUpPending}
              required
              toggleLabel={dict.auth.showConfirmPassword}
              inputTestId="invite-signup-confirm"
              toggleTestId="invite-signup-toggle-confirm"
              fieldTestId="invite-signup-confirm-field"
            />

            {signUpBannerMessage && (
              <Alert
                tone="error"
                ref={signUpErrorRef}
                tabIndex={-1}
                data-testid="invite-signup-error"
              >
                {signUpBannerMessage}
              </Alert>
            )}

            <Button
              type="submit"
              disabled={signUpPending}
              loading={signUpPending}
              data-testid="invite-signup-submit"
              className="w-full"
            >
              {signUpPending ? t.creatingPassword : t.createPasswordSubmit}
            </Button>
          </form>

          {isAccountExistsError && (
            <div className="space-y-3" data-testid="invite-account-exists-panel">
              <Alert
                tone="warning"
                ref={accountExistsAlertRef}
                tabIndex={-1}
                data-testid="invite-account-exists-alert"
              >
                {mapAuthErrorCode("account_already_exists", dict.auth)}
              </Alert>

              <form action={googleSignInAction}>
                <Button
                  variant="unstyled"
                  size="none"
                  type="submit"
                  data-testid="invite-existing-google-btn"
                  aria-label={dict.auth.continueWithGoogle}
                  className="bg-card text-foreground border-border hover:bg-muted active:bg-muted/80 focus-visible:ring-ring flex h-12 w-full items-center justify-center gap-3 rounded-lg border text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
                >
                  <GoogleLogoIcon />
                  <span>{dict.auth.continueWithGoogle}</span>
                </Button>
              </form>

              <div className="text-center">
                <Link
                  href="/manage/login"
                  data-testid="invite-existing-login-link"
                  className="text-primary focus-visible:ring-ring inline-flex min-h-11 items-center rounded-md px-2 text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
                >
                  {t.signInWithPasswordLink}
                </Link>
              </div>
            </div>
          )}

          <div className="border-border border-t pt-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleBackToChoices}
              disabled={signUpPending}
              data-testid="invite-back-to-choices"
              className="text-primary -ml-1 min-h-11"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t.backToChoices}</span>
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-5" data-testid="invite-choice-step">
          <div>
            <h3 className="text-title-sm text-foreground">
              {interpolate(t.title, { businessName })}
            </h3>
            <p className="text-muted-foreground mt-1 text-sm leading-snug">
              {interpolate(t.subtitle, { role: roleLabel })}
            </p>
          </div>

          <div className="bg-muted/40 border-border rounded-md border px-3 py-2">
            <p className="text-label-sm text-muted-foreground">{t.invitedEmailLabel}</p>
            <p
              className="text-body-sm text-foreground font-medium break-all"
              data-testid="invite-accept-email"
            >
              {email}
            </p>
          </div>

          <form action={googleSignInAction} data-testid="invite-google-form">
            <Button
              variant="unstyled"
              size="none"
              type="submit"
              data-testid="invite-google-btn"
              aria-label={dict.auth.continueWithGoogle}
              className="bg-card text-foreground border-border hover:bg-muted active:bg-muted/80 focus-visible:ring-ring flex h-12 w-full items-center justify-center gap-3 rounded-lg border text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
            >
              <GoogleLogoIcon />
              <span>{dict.auth.continueWithGoogle}</span>
            </Button>
          </form>

          <div className="relative flex items-center justify-center">
            <div className="absolute inset-0 flex items-center">
              <div className="border-border w-full border-t" />
            </div>
            <span className="bg-card text-muted-foreground text-caption relative px-3 font-semibold tracking-wider uppercase">
              {t.orDivider}
            </span>
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={handleChoosePassword}
            data-testid="invite-choose-password"
            className="h-12 w-full gap-2"
          >
            <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t.createPasswordOption}</span>
          </Button>

          <div className="border-border space-y-1 border-t pt-4 text-center">
            <p className="text-muted-foreground flex items-center justify-center gap-1.5 text-xs leading-snug">
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t.alreadyHaveAccountHint}</span>
            </p>
            <Link
              href="/manage/login"
              data-testid="invite-login-link"
              className="text-primary focus-visible:ring-ring inline-flex min-h-11 items-center rounded-md px-2 text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              {t.signInWithPasswordLink}
            </Link>
          </div>
        </div>
      )}
    </AuthPageShell>
  );
}
