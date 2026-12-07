import { Lock, Store } from "lucide-react";
import { signInMockAction } from "@/features/auth/actions";
import type { AuthErrorCode } from "@/domain/auth";
import { DEFAULT_LOCALE, getDictionary, type SupportedLocale } from "@/domain/i18n";
import { Alert, Button, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui";
import { AuthPageShell } from "./auth-page-shell";
import { LoginErrorBanner } from "./login-error-banner";
import { GoogleSignInButton } from "./google-sign-in-button";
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

          <GoogleSignInButton
            id="google-sign-in-btn"
            buttonTestId="btn-google-sign-in"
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

          <GoogleSignInButton
            id="google-sign-up-btn"
            buttonTestId="btn-google-sign-up"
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
