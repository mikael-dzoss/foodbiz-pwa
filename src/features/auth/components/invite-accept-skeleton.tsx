"use client";

import { useManagerLocale } from "@/components/i18n";
import { Skeleton } from "@/components/ui/skeleton";
import { AuthPageShell } from "./auth-page-shell";

/** Shared `AuthPageShell` loading skeleton used by `/manage/invite/accept` `<Suspense>` and `loading.tsx`. */
export function InviteAcceptSkeleton() {
  const { dict } = useManagerLocale();

  return (
    <AuthPageShell
      pageHeading={dict.login.pageHeading}
      skipToContentLabel={dict.nav.skipToContent}
      portalBadge={dict.login.portalBadge}
      footer={dict.login.footer}
    >
      <div className="space-y-5" role="status" data-testid="invite-accept-loading">
        <span className="sr-only">{dict.common.loading}</span>

        <div className="space-y-2" aria-hidden="true">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-56" />
        </div>

        <Skeleton className="h-14 w-full rounded-md" aria-hidden="true" />
        <Skeleton className="h-12 w-full rounded-lg" aria-hidden="true" />

        <div className="flex items-center gap-3" aria-hidden="true">
          <Skeleton className="h-px flex-1" />
          <Skeleton className="h-3 w-6" />
          <Skeleton className="h-px flex-1" />
        </div>

        <Skeleton className="h-12 w-full rounded-lg" aria-hidden="true" />
      </div>
    </AuthPageShell>
  );
}
