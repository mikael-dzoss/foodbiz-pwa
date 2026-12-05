"use client";

import Link from "next/link";
import { LayoutDashboard } from "lucide-react";
import { useEffect, useState } from "react";
import { getManagerStorefrontEntryAction } from "@/features/auth/manager-entry-action";
import { hasManagerStorefrontEntry } from "@/lib/pwa/manager-storefront-entry";
import { usePwaStandalone } from "@/lib/pwa/use-pwa-install";
import { Button } from "@/components/ui/button";

export interface BackToManagerButtonProps {
  label: string;
}

export function BackToManagerButton({ label }: BackToManagerButtonProps) {
  const isStandalone = usePwaStandalone();
  const [redirectTarget, setRedirectTarget] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    if (!isStandalone || !hasManagerStorefrontEntry()) return;

    void getManagerStorefrontEntryAction({ source: "manager-more" })
      .then((result) => {
        if (active) {
          setRedirectTarget(result.ok && result.data.show ? result.data.redirectTarget : null);
        }
      })
      .catch(() => {
        // The island stays hidden when the request cannot be completed.
      });

    return () => {
      active = false;
    };
  }, [isStandalone]);

  if (!redirectTarget) return null;

  return (
    <div
      className="pointer-events-none absolute top-18 z-50 w-full px-4 sm:px-6"
      data-testid="manager-entry"
    >
      <div className="mx-auto flex max-w-4xl justify-end">
        <Button asChild variant="outline" size="sm" className="pointer-events-auto gap-2 shadow-md">
          <Link href={redirectTarget} data-testid="link-back-to-manager">
            <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
            {label}
          </Link>
        </Button>
      </div>
    </div>
  );
}
