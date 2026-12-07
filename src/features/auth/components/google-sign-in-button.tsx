import { Button } from "@/components/ui";
import { signInWithGoogleAction } from "@/features/auth/actions";
import { GoogleLogoIcon } from "./google-logo-icon";
import { LoginNextInput } from "./login-error-banner";

export interface GoogleSignInButtonProps {
  readonly label: string;
  readonly action?: (formData: FormData) => Promise<void>;
  readonly next?: string;
  readonly id?: string;
  readonly formTestId?: string;
  readonly buttonTestId?: string;
}

/**
 * Shared Google OAuth form + button used across manager auth entry screens (`/manage/login` and
 * `/manage/invite/accept`). Keeps an optional sanitized `next` field when provided.
 */
export function GoogleSignInButton({
  label,
  action = signInWithGoogleAction,
  next,
  id,
  formTestId,
  buttonTestId,
}: GoogleSignInButtonProps) {
  return (
    <form action={action} data-testid={formTestId}>
      {next !== undefined && <LoginNextInput next={next} />}
      <Button
        variant="unstyled"
        size="none"
        id={id}
        type="submit"
        data-testid={buttonTestId}
        className="bg-card text-foreground border-border hover:bg-muted active:bg-muted/80 focus-visible:ring-ring flex h-12 w-full items-center justify-center gap-3 rounded-lg border text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none motion-reduce:transition-none"
      >
        <GoogleLogoIcon />
        <span>{label}</span>
      </Button>
    </form>
  );
}
