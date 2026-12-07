import { signOutAction } from "@/features/auth/actions";
import type { AuthErrorCode } from "@/domain/auth";
import {
  DEFAULT_LOCALE,
  getDictionary,
  interpolate,
  isSupportedLocale,
  type SupportedLocale,
} from "@/domain/i18n";
import { Alert, Button } from "@/components/ui";
import { resolveAuthErrorCode } from "./password-ui-helpers";

export interface LoginErrorBannerProps {
  error?: AuthErrorCode | string | null;
  locale?: SupportedLocale | string | null;
  email?: string | null;
}

export function LoginErrorBanner({ error, locale, email }: LoginErrorBannerProps) {
  if (!error) {
    return null;
  }

  const errorCode = resolveAuthErrorCode(error);

  const activeLocale: SupportedLocale =
    locale && isSupportedLocale(locale) ? locale : DEFAULT_LOCALE;

  const dict = getDictionary(activeLocale);
  const trimmedEmail = email?.trim() || null;
  const message =
    errorCode === "no_access" && trimmedEmail
      ? interpolate(dict.auth.noAccessWithEmail, { email: trimmedEmail })
      : dict.auth.errors[errorCode];
  const showSignOut =
    errorCode === "no_access" ||
    (errorCode === "invitation_already_member" && Boolean(trimmedEmail));

  return (
    <Alert tone="error" data-testid="login-error-alert" className="mb-5">
      <div className="flex flex-col gap-2">
        <span>{message}</span>
        {showSignOut && (
          <form action={signOutAction} className="mt-1">
            <input type="hidden" name="locale" value={activeLocale} />
            <Button
              variant="unstyled"
              size="none"
              type="submit"
              data-testid="login-error-signout-btn"
              className="focus-visible:ring-ring inline-flex min-h-9 items-center text-xs font-semibold text-current underline underline-offset-2 transition-colors hover:opacity-80 focus-visible:ring-2 focus-visible:outline-none"
            >
              {dict.auth.useAnotherAccount}
            </Button>
          </form>
        )}
      </div>
    </Alert>
  );
}

export function LoginNextInput({ next }: { next?: string | null }) {
  if (!next) return null;
  return <input type="hidden" name="next" value={next} />;
}
