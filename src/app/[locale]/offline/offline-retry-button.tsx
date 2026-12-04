"use client";

import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui";

export function OfflineRetryButton({ label }: { label: string }) {
  return (
    <Button
      type="button"
      onClick={() => globalThis.location.reload()}
      className="w-full gap-2 sm:w-auto"
      data-testid="offline-retry"
    >
      <RotateCw className="h-4 w-4" aria-hidden="true" />
      {label}
    </Button>
  );
}
