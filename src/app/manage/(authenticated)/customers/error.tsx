"use client";

import { useEffect } from "react";
import { ErrorState } from "@/components/feedback";
import { useManagerLocale } from "@/components/i18n";
import { reportClientError } from "@/lib/monitoring/client-report";

export default function CustomersError({ error, retry }: { error?: unknown; retry: () => void }) {
  const text = useManagerLocale().dict.customers;

  useEffect(() => {
    if (error === undefined) return;
    console.error(error);
    reportClientError(error, "manage-customers");
  }, [error]);

  return (
    <div className="mx-auto max-w-xl">
      <ErrorState
        headingLevel={1}
        title={text.title}
        message={text.loadFailed}
        onRetry={retry}
        retryLabel={text.retry}
        data-testid="customers-error"
      />
    </div>
  );
}
