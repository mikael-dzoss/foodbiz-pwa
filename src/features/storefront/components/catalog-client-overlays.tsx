"use client";

import { useEffect, useMemo, useState } from "react";
import { CategoryNav, type CategoryNavItem } from "@/components/navigation/category-nav";
import { prefersReducedMotion, useScrollSpy } from "@/components/navigation/use-scroll-spy";
import type { StorefrontDictionary, SupportedLocale } from "@/domain/i18n/types";
import type { GroupedCategory } from "../catalog-data";
import { MenuSearchDialog } from "./menu-search-dialog";
import { StorefrontCartBar } from "./storefront-cart-bar";
import { useMenuSearchOptional } from "../context/menu-search-context";

export interface CatalogStickyNavProps {
  items: readonly CategoryNavItem[];
  hasAnyProducts: boolean;
  menuTitle: string;
  menuSubtitle?: string | null;
  menuLabel: string;
  dismissLabel: string;
}

export function CatalogStickyNav({
  items,
  hasAnyProducts,
  menuTitle,
  menuSubtitle,
  menuLabel,
  dismissLabel,
}: CatalogStickyNavProps) {
  const sectionIds = useMemo(() => items.map((item) => item.id), [items]);
  const { activeId, setActiveId } = useScrollSpy(sectionIds);
  const [isPast, setIsPast] = useState(false);

  useEffect(() => {
    if (!hasAnyProducts || typeof IntersectionObserver === "undefined") return;
    const sentinel = document.querySelector<HTMLElement>('[data-testid="category-nav-sentinel"]');
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (!entry.isIntersecting) {
          const top = entry.boundingClientRect?.top;
          if (top === undefined || top <= 56) setIsPast(true);
        } else {
          setIsPast(false);
        }
      },
      { rootMargin: "-56px 0px 0px 0px", threshold: 0 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasAnyProducts]);

  if (!hasAnyProducts || !isPast || items.length === 0) return null;

  const handleSelectCategory = (categoryId: string) => {
    setActiveId(categoryId);
    const heading = document.getElementById(`category-heading-${categoryId}`);
    if (!heading) return;

    if (typeof heading.scrollIntoView === "function") {
      heading.scrollIntoView({
        behavior: prefersReducedMotion() ? "instant" : "smooth",
        block: "start",
      });
    }
    heading.focus({ preventScroll: true });
  };

  return (
    <div data-testid="sticky-category-nav" className="sticky top-14 z-30 -mx-4 -mb-14 sm:mx-0">
      <CategoryNav
        items={items}
        activeId={activeId}
        onSelect={handleSelectCategory}
        menuTitle={menuTitle}
        menuSubtitle={menuSubtitle}
        menuLabel={menuLabel}
        dismissLabel={dismissLabel}
        className="sm:border-border sm:rounded-b-xl sm:border-x"
      />
    </div>
  );
}

export interface CatalogSearchAndCartProps {
  groupedCategories: readonly GroupedCategory[];
  businessName: string;
  lowStockThreshold: number;
  minOrderAmount?: number;
  isAcceptingOrders: boolean;
  locale: SupportedLocale;
  dict: StorefrontDictionary;
}

export function CatalogSearchAndCart({
  groupedCategories,
  businessName,
  lowStockThreshold,
  minOrderAmount,
  isAcceptingOrders,
  locale,
  dict,
}: CatalogSearchAndCartProps) {
  const menuSearch = useMenuSearchOptional();
  const [localSearchOpen, setLocalSearchOpen] = useState(false);
  const searchOpen = menuSearch?.open ?? localSearchOpen;
  const setSearchOpen = menuSearch?.setOpen ?? setLocalSearchOpen;

  const handleRestoreLauncherFocus = () => {
    menuSearch?.launcherRef.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <MenuSearchDialog
        open={searchOpen}
        onOpenChange={setSearchOpen}
        onCloseRestoreFocus={handleRestoreLauncherFocus}
        groupedCategories={groupedCategories}
        businessName={businessName}
        lowStockThreshold={lowStockThreshold}
        minOrderAmount={minOrderAmount}
        isAcceptingOrders={isAcceptingOrders}
        locale={locale}
        dict={dict}
      />

      {!searchOpen && (
        <StorefrontCartBar locale={locale} dict={dict} minOrderAmount={minOrderAmount} />
      )}
    </>
  );
}
