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
import type { ManagerUser } from "@/domain/auth";
import { getManagerInitials, type Business } from "@/domain/business";
import { interpolate } from "@/domain/i18n";
import { markManagerStorefrontEntry } from "@/lib/pwa/manager-storefront-entry";
import { usePwaStandalone } from "@/lib/pwa/use-pwa-install";
import { useManagerLocale } from "@/components/i18n";

export interface MorePageProps {
  business: Pick<Business, "name" | "description" | "logoUrl">;
  manager?: Pick<ManagerUser, "name" | "avatarUrl">;
}

export function MorePage({ business, manager: activeManager }: MorePageProps) {
  const {
    locale,
    dict: { nav, manager, profile, settings, storefront },
  } = useManagerLocale();
  const isStandalone = usePwaStandalone();

  const initial = business.name.trim() ? business.name.trim()[0].toUpperCase() : "B";
  const description = business.description?.trim();
  const managerInitials = activeManager ? getManagerInitials(activeManager.name) : null;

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
        {activeManager && (
          <Link
            href="/manage/settings/account"
            aria-label={interpolate(profile.editProfileLinkLabel, { name: activeManager.name })}
            data-testid="more-manager-profile-link"
            className="border-border bg-muted/40 hover:bg-muted active:bg-muted/80 focus-visible:ring-ring mt-4 inline-flex min-h-9 max-w-full touch-manipulation items-center gap-2 rounded-full border py-1 pr-3 pl-1 transition-colors focus-visible:ring-2 focus-visible:outline-none"
          >
            {activeManager.avatarUrl ? (
              <Image
                src={activeManager.avatarUrl}
                alt=""
                width={28}
                height={28}
                sizes="28px"
                unoptimized
                data-testid="more-manager-avatar-image"
                className="border-border h-7 w-7 shrink-0 rounded-full border object-cover"
              />
            ) : (
              <span
                aria-hidden="true"
                data-testid="more-manager-avatar-fallback"
                className="bg-primary-soft text-primary-soft-foreground flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold"
              >
                {managerInitials}
              </span>
            )}
            <span className="text-body-sm text-foreground truncate font-medium">
              {activeManager.name}
            </span>
          </Link>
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

      <nav
        aria-label={storefront.legal}
        className="border-border divide-border mt-6 divide-y border-t pt-3"
      >
        <Link
          href={`/${locale}/legal/notice`}
          data-testid="more-legal-notice"
          className="text-foreground hover:bg-muted/50 focus-visible:ring-ring flex min-h-11 items-center px-1 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-hidden"
        >
          {storefront.legal}
        </Link>
        <Link
          href={`/${locale}/legal/privacy`}
          data-testid="more-legal-privacy"
          className="text-foreground hover:bg-muted/50 focus-visible:ring-ring flex min-h-11 items-center px-1 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-hidden"
        >
          {storefront.privacy}
        </Link>
        <Link
          href={`/${locale}/legal/terms`}
          data-testid="more-legal-terms"
          className="text-foreground hover:bg-muted/50 focus-visible:ring-ring flex min-h-11 items-center px-1 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-hidden"
        >
          {storefront.terms}
        </Link>
      </nav>
    </div>
  );
}
