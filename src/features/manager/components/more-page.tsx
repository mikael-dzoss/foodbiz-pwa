"use client";

import Image from "next/image";
import Link from "next/link";
import {
  BarChart3,
  ChevronRight,
  Clock,
  Folder,
  Receipt,
  Settings,
  Store,
  Users,
} from "lucide-react";
import type { Business } from "@/domain/business";
import { SoonItem } from "@/components/feedback";
import { markManagerStorefrontEntry } from "@/lib/pwa/manager-storefront-entry";
import { usePwaStandalone } from "@/lib/pwa/use-pwa-install";
import { useManagerLocale } from "@/components/i18n";

export interface MorePageProps {
  business: Pick<Business, "name" | "description" | "logoUrl">;
}

export function MorePage({ business }: MorePageProps) {
  const {
    locale,
    dict: { nav, manager, settings },
  } = useManagerLocale();
  const isStandalone = usePwaStandalone();

  const initial = business.name.trim() ? business.name.trim()[0].toUpperCase() : "B";
  const description = business.description?.trim();

  const menuItems = [
    {
      title: manager.moreStorefrontTitle,
      href: `/${locale}`,
      icon: Store,
      description: manager.moreItems.storefront,
      testId: "more-link-storefront",
    },
    {
      title: settings.openingHours.title,
      href: "/manage/settings/opening-hours",
      icon: Clock,
      description: settings.openingHours.navDescription,
      testId: "more-link-opening-hours",
    },
    {
      title: manager.categories,
      href: "/manage/categories",
      icon: Folder,
      description: manager.moreItems.categories,
      testId: "more-link-categories",
    },
    {
      title: nav.expenses,
      href: "/manage/expenses",
      icon: Receipt,
      description: manager.moreItems.expenses,
      testId: "more-link-expenses",
    },
    {
      title: nav.customers,
      href: "/manage/customers",
      icon: Users,
      description: manager.moreItems.customers,
      testId: "more-link-customers",
    },
    {
      title: nav.analytics,
      href: "/manage/analytics",
      icon: BarChart3,
      description: manager.moreItems.analytics,
      testId: "more-link-analytics",
    },
    {
      title: nav.settings,
      href: "/manage/settings",
      icon: Settings,
      description: manager.moreItems.settings,
      testId: "more-link-settings",
    },
  ];

  return (
    <div className="mx-auto w-full max-w-md px-4 py-6 pb-24" data-testid="more-page">
      {/* Shop Banner (~1/3 viewport height on mobile) */}
      <section
        aria-label={business.name}
        data-testid="more-shop-banner"
        className="border-border bg-card mb-6 flex min-h-56 flex-col items-center justify-center rounded-2xl border p-6 text-center shadow-2xs"
      >
        {business.logoUrl ? (
          <Image
            src={business.logoUrl}
            alt=""
            width={64}
            height={64}
            sizes="64px"
            unoptimized={business.logoUrl.startsWith("data:")}
            data-testid="more-banner-logo"
            className="border-border mb-3 h-16 w-16 rounded-full border object-cover"
          />
        ) : (
          <div
            aria-hidden="true"
            data-testid="more-banner-avatar"
            className="bg-primary-soft text-primary-soft-foreground mb-3 flex h-16 w-16 items-center justify-center rounded-full text-2xl font-bold"
          >
            {initial}
          </div>
        )}
        <h1 className="text-title-lg text-foreground">{business.name}</h1>
        {description && (
          <p className="text-body-sm text-muted-foreground mt-1.5 max-w-sm">{description}</p>
        )}
      </section>

      {/* Navigation Entries */}
      <nav aria-label={manager.moreTitle}>
        <div className="border-border bg-card divide-border divide-y rounded-2xl border shadow-2xs">
          {menuItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                data-testid={item.testId}
                onClick={
                  item.testId === "more-link-storefront" && isStandalone
                    ? markManagerStorefrontEntry
                    : undefined
                }
                className="hover:bg-muted/50 active:bg-muted focus-visible:ring-ring flex min-h-14 items-center justify-between gap-3 p-4 transition-colors first:rounded-t-2xl last:rounded-b-2xl focus-visible:ring-2 focus-visible:outline-none"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <div className="bg-primary-soft text-primary-soft-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-label-md text-foreground block">{item.title}</span>
                    <span className="text-body-sm text-muted-foreground block truncate">
                      {item.description}
                    </span>
                  </div>
                </div>
                <ChevronRight
                  className="text-muted-foreground/60 h-5 w-5 shrink-0"
                  aria-hidden="true"
                />
              </Link>
            );
          })}
        </div>
      </nav>

      {/* TODO(legal): replace with links to /[locale]/legal/* once the legal pages ship (#97);
          see LEGAL_PAGES_AVAILABLE in config/app. */}
      <div className="border-border divide-border mt-6 divide-y border-t pt-3">
        <SoonItem
          featureKey="legal.terms"
          description=""
          className="bg-transparent px-0"
          data-testid="soon-legal-terms"
        />
        <SoonItem
          featureKey="legal.privacy"
          description=""
          className="border-b-0 bg-transparent px-0"
          data-testid="soon-legal-privacy"
        />
      </div>
    </div>
  );
}
