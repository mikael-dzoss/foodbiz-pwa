import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";

export interface SettingsSubpageHeaderProps {
  backHref: string;
  backLabel: string;
  backTestId?: string;
  title: string;
  description?: ReactNode;
  /** Optional extra line between title and description (e.g. collection point name). */
  subtitle?: ReactNode;
  /** Optional right-aligned action button (e.g. Add button on list sub-pages). */
  action?: ReactNode;
}

export function SettingsSubpageHeader({
  backHref,
  backLabel,
  backTestId = "back-to-settings",
  title,
  description,
  subtitle,
  action,
}: SettingsSubpageHeaderProps) {
  return (
    <div className="mb-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <Link
            href={backHref}
            data-testid={backTestId}
            aria-label={backLabel}
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring -ml-2 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:ring-2 focus-visible:outline-none"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </Link>
          <h1 className="text-title-lg text-foreground min-w-0">{title}</h1>
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      {subtitle}
      {description ? (
        <p className="text-body-sm text-muted-foreground mt-1">{description}</p>
      ) : null}
    </div>
  );
}
