"use client";

import { useManagerLocale } from "@/components/i18n";
import { Skeleton } from "@/components/ui/skeleton";

export default function TeamSettingsLoading() {
  const { loading } = useManagerLocale().dict.common;

  return (
    <div
      className="mx-auto w-full max-w-md space-y-6 px-4 py-6 pb-24"
      role="status"
      data-testid="team-settings-loading"
    >
      <span className="sr-only">{loading}</span>

      <div className="space-y-2" aria-hidden="true">
        <Skeleton className="h-8 w-36" />
        <Skeleton className="h-4 w-56" />
      </div>

      <div className="border-border bg-card space-y-3 rounded-2xl border p-4" aria-hidden="true">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>

      <div
        className="border-border bg-card divide-border divide-y overflow-hidden rounded-2xl border"
        aria-hidden="true"
      >
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className="flex items-center gap-3 p-4">
            <Skeleton className="h-12 w-12 shrink-0 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-4 w-20" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
