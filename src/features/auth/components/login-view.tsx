import { Lock, Store } from "lucide-react";
import { signInMockAction, signInWithGoogleAction } from "@/features/auth/actions";
import type { AuthErrorCode } from "@/domain/auth";
import { DEFAULT_LOCALE, getDictionary, type SupportedLocale } from "@/domain/i18n";
import { Alert, Button, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui";
import { AuthPageShell } from "./auth-page-shell";
import { LoginErrorBanner, LoginNextInput } from "./login-error-banner";
import { PasswordSignInForm } from "./password-sign-in-form";

const AUTH_MODE_TRIGGER_CLASS =
  "text-muted-foreground hover:text-foreground data-[state=active]:border-border data-[state=active]:bg-card data-[state=active]:text-foreground min-h-11 rounded-lg border border-transparent px-3 py-2 text-label-md data-[state=active]:shadow-xs motion-reduce:transition-none";

export type AuthEntryMode = "signin" | "signup";

export interface LoginViewProps {
  error?: AuthErrorCode | string | null;
  locale?: SupportedLocale;
  next?: string;
  showDemoAccount?: boolean;
  noAccessEmail?: string | null;
  initialMode?: AuthEntryMode;
}

interface GoogleAuthButtonProps {
  id: string;
  testId: string;
  label: string;
  next?: string;
}

/** Shared Google OAuth entry button used in both Sign-in and Sign-up tabs. */
function GoogleAuthButton({ id, testId, label, next }: GoogleAuthButtonProps) {
  return (
    <form action={signInWithGoogleAction}>
      <LoginNextInput next={next} />
      <Button
        variant="unstyled"
        size="none"
        id={id}
        data-testid={testId}
        type="submit"
        aria-label={label}
        className="bg-card text-foreground border-border hover:bg-muted active:bg-muted/80 focus-visible:ring-ring flex h-12 w-full items-center justify-center gap-3 rounded-lg border text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none motion-reduce:transition-none"
      >
        {/* Google brand mark: its official colours are exempt from the token rule. */}
        <svg aria-hidden="true" className="h-4 w-4 shrink-0" viewBox="0 0 24 24">
          <path
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            fill="#4285F4"
          />
          <path
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            fill="#34A853"
          />
          <path
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
            fill="#FBBC05"
          />
          <path
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
            fill="#EA4335"
          />
        </svg>
        <span>{label}</span>
      </Button>
    </form>
  );
}

function SectionDivider({ label }: { label: string }) {
  return (
    <div className="relative my-5 flex items-center justify-center">
      <div className="absolute inset-0 flex items-center">
        <div className="border-border w-full border-t" />
      </div>
      <span className="bg-card text-muted-foreground text-caption relative px-3 font-semibold tracking-wider uppercase">
        {label}
      </span>
    </div>
  );
}

/**
 * Manager authentication view (`/manage/login`) with Sign-in (Google + email/password)
 * and Sign-up (Google-only with 7-day invitation notice).
 */
export function LoginView({
  error,
  locale = DEFAULT_LOCALE,
  next,
  showDemoAccount = false,
  noAccessEmail,
  initialMode = "signin",
}: LoginViewProps) {
  const dict = getDictionary(locale);

  return (
    <AuthPageShell
      pageHeading={dict.login.pageHeading}
      skipToContentLabel={dict.nav.skipToContent}
      portalBadge={dict.login.portalBadge}
      footer={dict.login.footer}
    >
      {/* Accessible OAuth Error Banner */}
      <LoginErrorBanner error={error} locale={locale} email={noAccessEmail} />

      <Tabs
        key={initialMode}
        defaultValue={initialMode}
        className="w-full"
        data-testid="auth-mode-tabs"
      >
        <TabsList
          aria-label={dict.login.modeTabsLabel}
          data-testid="auth-mode-tablist"
          className="bg-muted mb-5 grid h-auto w-full grid-cols-2 gap-1 rounded-xl p-1"
        >
          <TabsTrigger value="signin" data-testid="tab-sign-in" className={AUTH_MODE_TRIGGER_CLASS}>
            {dict.login.signInTab}
          </TabsTrigger>
          <TabsTrigger value="signup" data-testid="tab-sign-up" className={AUTH_MODE_TRIGGER_CLASS}>
            {dict.login.signUpTab}
          </TabsTrigger>
        </TabsList>

        {/* Kept mounted (hidden when inactive) so switching tabs never wipes typed credentials. */}
        <TabsContent
          value="signin"
          forceMount
          data-testid="panel-sign-in"
          className="mt-0 data-[state=inactive]:hidden"
        >
          <div className="mb-6">
            <h3 className="text-title-sm text-foreground">{dict.login.welcome}</h3>
            <p className="text-muted-foreground mt-1 text-sm leading-snug">{dict.login.intro}</p>
          </div>

          <GoogleAuthButton
            id="google-sign-in-btn"
            testId="btn-google-sign-in"
            label={dict.auth.continueWithGoogle}
            next={next}
          />

          <SectionDivider label={dict.login.orDivider} />

          <PasswordSignInForm locale={locale} next={next} />

          {/* M5: Demo Account & Divider ONLY rendered when showDemoAccount is true */}
          {showDemoAccount && (
            <>
              <SectionDivider label={dict.login.developmentDivider} />

              <form action={signInMockAction}>
                <Button
                  variant="unstyled"
                  size="none"
                  id="sign-in-submit-btn"
                  type="submit"
                  data-testid="btn-demo-sign-in"
                  aria-label={dict.login.demoSignIn}
                  className="bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:ring-ring flex h-12 w-full items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-opacity focus-visible:ring-2 focus-visible:outline-none active:opacity-90 motion-reduce:transition-none"
                >
                  <Store className="h-4.5 w-4.5" />
                  <span>{dict.login.demoSignIn}</span>
                </Button>
              </form>
            </>
          )}
        </TabsContent>

        <TabsContent value="signup" data-testid="panel-sign-up" className="mt-0">
          <div className="mb-5">
            <h3 className="text-title-sm text-foreground">{dict.login.signUpHeading}</h3>
            <p className="text-muted-foreground mt-1 text-sm leading-snug">
              {dict.login.signUpIntro}
            </p>
          </div>

          <Alert
            tone="info"
            role="none"
            title={dict.login.signUpNotice}
            data-testid="sign-up-invitation-notice"
            className="mb-5"
          >
            {dict.login.signUpEmailMethodNote}
          </Alert>

          <GoogleAuthButton
            id="google-sign-up-btn"
            testId="btn-google-sign-up"
            label={dict.auth.continueWithGoogle}
            next={next}
          />
        </TabsContent>
      </Tabs>

      {/* Helper Note & Compliance */}
      <div className="border-border mt-5 flex items-center justify-center gap-1.5 border-t pt-4 text-center">
        <Lock className="text-muted-foreground h-4 w-4 shrink-0" />
        <p className="text-muted-foreground text-xs leading-snug">{dict.login.restricted}</p>
      </div>
    </AuthPageShell>
  );
}
