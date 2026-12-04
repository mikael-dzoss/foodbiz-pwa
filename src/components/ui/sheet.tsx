"use client";

import * as React from "react";
import { useUiChromeLabels } from "@/components/i18n/ui-locale-context";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;
export const SheetPortal = DialogPrimitive.Portal;

export const SheetOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-black/60 backdrop-blur-xs transition-opacity duration-200 motion-reduce:transition-none",
      className,
    )}
    {...props}
  />
));
SheetOverlay.displayName = DialogPrimitive.Overlay.displayName;

export const SheetContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    side?: "bottom" | "top" | "left" | "right";
    "data-testid"?: string;
    /** Accessible name of the close button; manager screens default to the manager locale. */
    closeLabel?: string;
  }
>(({ side = "bottom", className, children, "data-testid": testId, closeLabel, ...props }, ref) => {
  const managerClose = useUiChromeLabels().closeLabel;
  return (
    <SheetPortal>
      <SheetOverlay />
      <DialogPrimitive.Content
        ref={ref}
        className={cn(
          // A SheetFooter carries the bottom safe-area padding itself, so the content drops its own.
          "bg-card fixed z-50 gap-4 p-6 shadow-lg transition-transform duration-200 ease-out has-[[data-slot=sheet-footer]]:pb-0 motion-reduce:transition-none",
          side === "bottom" &&
            "border-border pb-safe-6 inset-x-0 bottom-0 max-h-[90vh] overflow-y-auto rounded-t-xl border-t",
          side === "right" && "border-border inset-y-0 right-0 h-full w-3/4 max-w-sm border-l",
          side === "left" &&
            "border-border pb-safe-6 inset-y-0 left-0 flex h-full w-4/5 max-w-xs flex-col border-r",
          className,
        )}
        data-testid={testId}
        {...props}
      >
        {side === "bottom" && (
          <div className="bg-muted-foreground/30 mx-auto mb-4 h-1.5 w-12 rounded-full" />
        )}
        {children}
        <DialogPrimitive.Close className="focus:ring-ring absolute top-3 right-3 inline-flex min-h-9 min-w-9 items-center justify-center rounded-sm opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-none">
          <X className="h-4 w-4" />
          <span className="sr-only">{closeLabel ?? managerClose}</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </SheetPortal>
  );
});
SheetContent.displayName = "SheetContent";

export const SheetHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col space-y-2 pr-10 text-left", className)} {...props} />
);
SheetHeader.displayName = "SheetHeader";

/**
 * Sticky action row for a scrolling bottom sheet; keep it last in `SheetContent` (a wrapping form is fine):
 * the content then drops its bottom padding, so the footer sits flush with the sheet's bottom edge
 * and adds the safe-area inset once, below its buttons.
 */
export const SheetFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    data-slot="sheet-footer"
    className={cn(
      "border-border bg-card pb-safe-4 sticky bottom-0 z-10 -mx-6 mt-6 flex flex-col-reverse gap-2 border-t px-4 pt-4 sm:flex-row sm:justify-end",
      className,
    )}
    {...props}
  />
);
SheetFooter.displayName = "SheetFooter";

export const SheetTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-title-md text-foreground", className)}
    {...props}
  />
));
SheetTitle.displayName = DialogPrimitive.Title.displayName;

export const SheetDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-body-sm text-muted-foreground", className)}
    {...props}
  />
));
SheetDescription.displayName = DialogPrimitive.Description.displayName;
