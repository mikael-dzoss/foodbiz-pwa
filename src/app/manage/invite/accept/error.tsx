"use client";

import { useEffect } from "react";
import Link from "next/link";
import { ErrorState } from "@/components/feedback";
import { useManagerLocale } from "@/components/i18n";
import { Button } from "@/components/ui/button";
import { AuthPageShell } from "@/features/auth/components/auth-page-shell";
import { reportClientError } from "@/lib/monitoring/client-report";

/** Error boundary for `/manage/invite/accept`; shows generic localized retry state inside the auth shell. */
export default function ManageInviteAcceptError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  const { dict } = useManagerLocale();
  const { pageError, retry: retryLabel } = dict.common;
  const digest =
    error instanceof Error && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : undefined;

  useEffect(() => {
    console.error(error);
    reportClientError(error, "manage-invite-accept");
  }, [error]);

  return (
    <AuthPageShell
      pageHeading={pageError.title}
      skipToContentLabel={dict.nav.skipToContent}
      portalBadge={dict.login.portalBadge}
      footer={dict.login.footer}
    >
      <div className="space-y-4" data-testid="invite-accept-error">
        <ErrorState
          headingLevel={3}
          title={pageError.title}
          message={pageError.message}
          onRetry={retry}
          retryLabel={retryLabel}
          data-testid="invite-accept-error-state"
        />
        {digest && (
          <p
            className="text-label-sm text-muted-foreground text-center"
            data-testid="invite-accept-error-ref"
          >
            {pageError.reference}: {digest}
          </p>
        )}
        <Button asChild variant="outline" className="w-full">
          <Link href="/manage/login" data-testid="invite-accept-error-login">
            {dict.auth.passwordReset.backToLogin}
          </Link>
        </Button>
      </div>
    </AuthPageShell>
  );
}
