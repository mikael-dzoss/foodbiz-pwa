"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ErrorState } from "@/components/feedback/error-state";
import { Button } from "@/components/ui/button";
import { routeErrorCopy } from "@/domain/i18n/areas/route-errors";
import { DEFAULT_LOCALE, isSupportedLocale } from "@/domain/i18n/types";
import { reportClientError } from "@/lib/monitoring/client-report";

/** Storefront error boundary: a failed data read shows a retry state, never fallback data. */
export default function LocaleError({ error, retry }: { error: unknown; retry: () => void }) {
  const params = useParams<{ locale?: string }>();
  const locale = params.locale && isSupportedLocale(params.locale) ? params.locale : DEFAULT_LOCALE;
  const dict = routeErrorCopy[locale];

  useEffect(() => {
    console.error(error);
    reportClientError(error, "storefront");
  }, [error]);

  return (
    <div className="mx-auto max-w-xl px-4 py-8">
      <ErrorState
        headingLevel={1}
        title={dict.pageErrorTitle}
        message={dict.pageErrorMessage}
        onRetry={retry}
        retryLabel={dict.pageErrorRetry}
        data-testid="storefront-error"
      />
      <div className="mt-4 flex justify-center">
        <Button asChild variant="outline">
          <Link href={`/${locale}`} data-testid="storefront-error-home">
            {dict.pageErrorHome}
          </Link>
        </Button>
      </div>
    </div>
  );
}
