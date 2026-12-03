import type { Metadata } from "next";
import Link from "next/link";
import { WifiOff } from "lucide-react";
import { getDictionary, SUPPORTED_LOCALES } from "@/domain/i18n";
import { resolveStorefrontLocale } from "@/features/storefront/metadata";
import { OfflineRetryButton } from "./offline-retry-button";

export async function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }));
}

export interface OfflinePageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: OfflinePageProps): Promise<Metadata> {
  const locale = resolveStorefrontLocale((await params).locale);
  const copy = getDictionary(locale).offline;
  return {
    title: copy.title,
    description: copy.description,
    robots: { index: false, follow: false },
  };
}

export default async function OfflinePage({ params }: OfflinePageProps) {
  const locale = resolveStorefrontLocale((await params).locale);
  const copy = getDictionary(locale).offline;

  return (
    <section
      aria-labelledby="offline-title"
      data-testid="offline-page"
      className="flex min-h-[28rem] items-center justify-center py-8"
    >
      <div className="mx-auto flex w-full max-w-md flex-col items-center space-y-5 text-center">
        <span
          aria-hidden="true"
          className="bg-primary-soft text-primary-soft-foreground flex h-14 w-14 items-center justify-center rounded-full"
        >
          <WifiOff className="h-7 w-7" />
        </span>
        <div className="space-y-2">
          <h1 id="offline-title" className="text-title-lg text-foreground">
            {copy.title}
          </h1>
          <p className="text-body-md text-muted-foreground">{copy.description}</p>
        </div>
        <div className="flex w-full flex-col items-center gap-3 sm:flex-row sm:justify-center">
          <OfflineRetryButton label={copy.retry} />
          <Link
            href={`/${locale}`}
            className="text-label-md text-info inline-flex min-h-11 items-center justify-center rounded-md px-4 underline-offset-4 hover:underline"
          >
            {copy.home}
          </Link>
        </div>
      </div>
    </section>
  );
}
