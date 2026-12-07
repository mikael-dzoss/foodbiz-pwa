"use client";

import { useEffect } from "react";
import Link from "next/link";
import { ErrorState } from "@/components/feedback";
import { Button } from "@/components/ui/button";
import { useManagerLocale } from "@/components/i18n";

/** Error boundary for Settings > Team (#522); shows generic localized retry state. */
export default function TeamSettingsError({
  error,
  retry,
  reset,
}: {
  error: unknown;
  retry?: () => void;
  reset?: () => void;
}) {
  const { pageError, retry: retryLabel, backTo } = useManagerLocale().dict.common;
  const settingsTitle = useManagerLocale().dict.settings.title;
  const digest =
    error instanceof Error && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : undefined;

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto w-full max-w-md space-y-3 px-4 py-6" data-testid="team-settings-error">
      <ErrorState
        headingLevel={1}
        title={pageError.title}
        message={pageError.message}
        onRetry={retry ?? reset}
        retryLabel={retryLabel}
        data-testid="team-settings-error-state"
      />
      {digest && (
        <p
          className="text-muted-foreground text-center text-xs"
          data-testid="team-settings-error-ref"
        >
          {pageError.reference}: {digest}
        </p>
      )}
      <div className="flex justify-center">
        <Button asChild variant="outline">
          <Link href="/manage/settings" data-testid="team-settings-error-back">
            {backTo.replace("{destination}", settingsTitle)}
          </Link>
        </Button>
      </div>
    </div>
  );
}
