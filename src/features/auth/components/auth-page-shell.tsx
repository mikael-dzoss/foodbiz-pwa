import type { ReactNode } from "react";
import { SkipLink } from "@/components/ui/skip-link";

export interface AuthPageShellProps {
  pageHeading: string;
  skipToContentLabel: string;
  portalBadge: string;
  footer: string;
  children: ReactNode;
}

/**
 * Shared mobile-first card shell for manager authentication routes (`/manage/login*`).
 * Keeps content top-aligned inside the viewport so validation errors never shift the brand or inputs upward.
 */
export function AuthPageShell({
  pageHeading,
  skipToContentLabel,
  portalBadge,
  footer,
  children,
}: AuthPageShellProps) {
  return (
    <div className="bg-background text-foreground selection:bg-primary-soft selection:text-primary flex min-h-screen flex-col items-center justify-between antialiased">
      <SkipLink label={skipToContentLabel} />
      <h1 className="sr-only">{pageHeading}</h1>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-between px-4 pb-6 focus:outline-none"
      >
        <header className="border-border mx-auto flex h-14 w-full max-w-sm items-center justify-between border-b px-2">
          <div className="w-9" />
          <div className="text-primary text-lg font-bold tracking-tight">FoodBiz</div>
          <div className="w-9" />
        </header>

        <div className="flex flex-1 flex-col py-6">
          <section className="mb-6 flex flex-col items-center text-center">
            <div className="bg-primary-soft border-border/40 mb-3.5 flex h-12 w-12 items-center justify-center rounded-lg border shadow-none">
              <span className="text-primary text-2xl font-bold tracking-tighter">F</span>
            </div>
            <h2 className="text-title-lg text-foreground">FoodBiz</h2>
            <div className="mt-1.5">
              <span className="text-primary-soft-foreground bg-primary-soft inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-normal">
                {portalBadge}
              </span>
            </div>
          </section>

          <section className="bg-card border-border rounded-lg border p-6 shadow-none">
            {children}
          </section>
        </div>

        <footer className="pt-2 pb-2 text-center">
          <p className="text-muted-foreground text-caption tracking-normal tabular-nums">
            {footer}
          </p>
        </footer>
      </main>
    </div>
  );
}
