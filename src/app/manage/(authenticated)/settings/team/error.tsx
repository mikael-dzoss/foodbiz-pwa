"use client";

import { useEffect } from "react";
import Link from "next/link";
import { interpolate } from "@/domain/i18n";
import { ErrorState } from "@/components/feedback";
import { useManagerLocale } from "@/components/i18n";
import { Button } from "@/components/ui/button";
import { reportClientError } from "@/lib/monitoring/client-report";

/** Error boundary for Settings > Team (#522); shows generic localized retry state. */
export default function TeamSettingsError({ error, retry }: { error: unknown; retry: () => void }) {
  const { dict } = useManagerLocale();
  const { pageError, retry: retryLabel, backTo } = dict.common;
  const digest =
    error instanceof Error && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : undefined;

  useEffect(() => {
    console.error(error);
    reportClientError(error, "manage-team-settings");
  }, [error]);

  return (
    <div className="mx-auto w-full max-w-md space-y-3 px-4 py-6" data-testid="team-settings-error">
      <ErrorState
        headingLevel={1}
        title={pageError.title}
        message={pageError.message}
        onRetry={retry}
        retryLabel={retryLabel}
        data-testid="team-settings-error-state"
      />
      {digest && (
        <p
          className="text-label-sm text-muted-foreground text-center"
          data-testid="team-settings-error-ref"
        >
          {pageError.reference}: {digest}
        </p>
      )}
      <div className="flex justify-center">
        <Button asChild variant="outline">
          <Link href="/manage/settings" data-testid="team-settings-error-back">
            {interpolate(backTo, { destination: dict.settings.title })}
          </Link>
        </Button>
      </div>
    </div>
  );
}
