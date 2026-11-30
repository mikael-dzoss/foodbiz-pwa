"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import {
  Dialog,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export interface StorefrontSheetProps {
  children: ReactNode;
  title: string;
  description?: string;
  closeLabel: string;
  testId?: string;
}

/**
 * Full-height modal sheet for route-intercepted storefront flows (cart, checkout).
 * Closing via the close button, Escape, or backdrop calls `router.back()` so browser
 * and PWA history stay aligned with the underlying page.
 */
export function StorefrontSheet({
  children,
  title,
  description,
  closeLabel,
  testId = "storefront-sheet",
}: StorefrontSheetProps) {
  const router = useRouter();

  const handleClose = () => {
    router.back();
  };

  return (
    <Dialog
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          handleClose();
        }
      }}
    >
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          aria-modal="true"
          aria-describedby={description ? undefined : undefined}
          data-testid={testId}
          className={cn(
            "bg-background fixed inset-0 z-50 flex h-dvh flex-col overflow-hidden focus:outline-hidden",
            "animate-fade-in transition-transform duration-200 ease-out motion-reduce:animate-none motion-reduce:transition-none",
            "sm:border-border sm:inset-x-auto sm:top-4 sm:bottom-4 sm:left-1/2 sm:h-auto sm:max-h-[calc(100dvh-2rem)] sm:w-full sm:max-w-2xl sm:-translate-x-1/2 sm:rounded-lg sm:border sm:shadow-lg lg:max-w-3xl",
          )}
        >
          <DialogTitle className="sr-only">{title}</DialogTitle>
          {description ? (
            <DialogDescription className="sr-only">{description}</DialogDescription>
          ) : null}

          <div className="border-border/60 bg-background/95 pt-safe-min-2 relative flex shrink-0 items-center justify-end border-b px-4 pb-2 backdrop-blur-md">
            <div
              aria-hidden="true"
              className="bg-muted-foreground/30 absolute left-1/2 h-1.5 w-12 -translate-x-1/2 rounded-full sm:hidden"
            />
            <DialogPrimitive.Close
              data-testid="storefront-sheet-close"
              aria-label={closeLabel}
              className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg transition-colors focus-visible:ring-2 focus-visible:outline-hidden active:scale-95 motion-reduce:transform-none motion-reduce:transition-none"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </DialogPrimitive.Close>
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain">
            <div className="pb-safe-6 mx-auto w-full max-w-4xl px-4 py-4 sm:px-6">{children}</div>
          </div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
