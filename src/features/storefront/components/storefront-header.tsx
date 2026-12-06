"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ShoppingCart, ArrowLeft, Share2, Search } from "lucide-react";
import type { StorefrontDictionary, SupportedLocale } from "@/domain/i18n";
import { useCartOptional } from "../context/cart-context";
import { useMenuSearchOptional } from "../context/menu-search-context";
import { StorefrontMenuDrawer } from "./storefront-menu-drawer";
import { StorefrontThemeControl } from "./storefront-theme-control";
import { InstallAppCard } from "./install-app-card";
import { Button } from "@/components/ui/button";

const STOREFRONT_HEADER_HEIGHT_PX = 56;

export interface StorefrontHeaderProps {
  locale: SupportedLocale;
  dict: StorefrontDictionary;
  businessName?: string;
  logoUrl?: string | null;
  bannerUrl?: string | null;
  cartCount?: number;
}

export function StorefrontHeader({
  locale,
  dict,
  businessName = "Les Saveurs du Continent",
  logoUrl,
  bannerUrl,
  cartCount,
}: StorefrontHeaderProps) {
  const pathname = usePathname() || `/${locale}`;
  const cart = useCartOptional();
  const effectiveCartCount = cartCount !== undefined ? cartCount : (cart?.totalCount ?? 0);

  // Compute swapped pathname for EN and FR
  const pathForEn = pathname.startsWith(`/${locale}`)
    ? pathname.replace(`/${locale}`, "/en")
    : `/en`;
  const pathForFr = pathname.startsWith(`/${locale}`)
    ? pathname.replace(`/${locale}`, "/fr")
    : `/fr`;

  const localePrefix = `/${locale}`;
  const routePath = pathname.startsWith(localePrefix)
    ? pathname.slice(localePrefix.length) || "/"
    : pathname;
  const isInfoPage = routePath.startsWith("/info");
  const isProductPage = routePath.startsWith("/p/");
  const isHomePage = routePath === "/";
  const isTrackingPage =
    routePath.startsWith("/track") ||
    (routePath.startsWith("/order/") && !routePath.endsWith("/confirmed"));
  const rightAction: "search" | "cart" | "share" | null = isHomePage
    ? "search"
    : isInfoPage
      ? "share"
      : isProductPage || isTrackingPage
        ? "cart"
        : null;
  const menuSearch = useMenuSearchOptional();
  const hasBanner = Boolean(bannerUrl) && isHomePage;
  const activeSentinelRef = useRef<HTMLDivElement | null>(null);
  const [sentinelNode, setSentinelNode] = useState<HTMLDivElement | null>(null);
  const [bannerVisibility, setBannerVisibility] = useState<{
    sentinel: HTMLDivElement | null;
    isIntersecting: boolean;
  }>({ sentinel: null, isIntersecting: true });
  const setSentinelRef = useCallback((node: HTMLDivElement | null) => {
    activeSentinelRef.current = node;
    setSentinelNode(node);
    if (!node) return;

    // Seed visibility before paint; IntersectionObserver's initial callback is asynchronous.
    const sentinelBounds = node.getBoundingClientRect();
    setBannerVisibility({
      sentinel: node,
      isIntersecting:
        sentinelBounds.bottom > STOREFRONT_HEADER_HEIGHT_PX &&
        sentinelBounds.top < window.innerHeight &&
        sentinelBounds.right > 0 &&
        sentinelBounds.left < window.innerWidth,
    });
  }, []);
  const bannerInView =
    bannerVisibility.sentinel === sentinelNode ? bannerVisibility.isIntersecting : true;

  useEffect(() => {
    if (!hasBanner) return;
    const node = sentinelNode;
    if (!node) return;

    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry || activeSentinelRef.current !== node) return;
        setBannerVisibility({ sentinel: node, isIntersecting: entry.isIntersecting });
      },
      { rootMargin: `-${STOREFRONT_HEADER_HEIGHT_PX}px 0px 0px 0px`, threshold: 0 },
    );

    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, [hasBanner, sentinelNode]);

  const isFloatingBanner = hasBanner && bannerInView;

  const handleShare = async () => {
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: businessName,
          url: window.location.href,
        });
      } catch {
        // User cancelled or share dismissed
      }
    }
  };

  const headerClassName = !hasBanner
    ? "border-border bg-card/95 sticky top-0 z-40 w-full border-b backdrop-blur-md"
    : isFloatingBanner
      ? "sticky top-0 z-40 -mb-14 w-full border-b border-transparent bg-transparent"
      : "border-border bg-card sticky top-0 z-40 -mb-14 w-full border-b";

  return (
    <>
      <header data-testid="storefront-header" className={headerClassName}>
        <div className="mx-auto flex min-h-14 max-w-4xl items-center justify-between gap-2 px-4 py-1.5 sm:px-6">
          {/* Left Side: Contextual Navigation or Brand Identity */}
          {isInfoPage ? (
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Link
                href={`/${locale}`}
                aria-label={dict.backToCatalog}
                className="text-primary hover:bg-muted flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors active:scale-95"
              >
                <ArrowLeft className="h-5 w-5" />
              </Link>
              <div className="flex min-w-0 items-center gap-1.5">
                {/* Not a heading: the page's h1 is the business name inside the info view. */}
                <p className="text-title-md text-foreground">{dict.storeInfo}</p>
                <span className="border-border bg-muted text-muted-foreground text-caption rounded border px-1.5 py-0.5 font-medium">
                  {dict.aboutBadge}
                </span>
              </div>
            </div>
          ) : isProductPage ? (
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Link
                href={`/${locale}`}
                aria-label={dict.backToCatalog}
                className="text-primary hover:bg-muted flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors active:scale-95"
              >
                <ArrowLeft className="h-5 w-5" />
              </Link>
              {logoUrl ? (
                <Image
                  src={logoUrl}
                  alt=""
                  width={32}
                  height={32}
                  sizes="32px"
                  unoptimized={logoUrl.startsWith("data:")}
                  data-testid="header-logo"
                  className="border-border h-8 w-8 shrink-0 rounded-full border object-cover"
                />
              ) : null}
              <span
                title={businessName}
                className="text-foreground text-label-strong sm:text-title-sm line-clamp-2 min-w-0 break-words"
              >
                {businessName}
              </span>
            </div>
          ) : (
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <StorefrontMenuDrawer
                locale={locale}
                dict={dict}
                businessName={businessName}
                footer={
                  <div
                    data-testid="storefront-drawer-footer"
                    className="border-border mt-3 border-t pt-3"
                  >
                    <StorefrontThemeControl dict={dict} />
                    <InstallAppCard dict={dict} locale={locale} />
                  </div>
                }
                buttonClassName={
                  isFloatingBanner
                    ? "ml-0 h-10 w-10 rounded-full bg-card text-foreground shadow-sm hover:bg-card/90"
                    : undefined
                }
              />
              {!isFloatingBanner && (
                <>
                  {logoUrl ? (
                    <Image
                      src={logoUrl}
                      alt=""
                      width={32}
                      height={32}
                      sizes="32px"
                      unoptimized={logoUrl.startsWith("data:")}
                      data-testid="header-logo"
                      className="border-border h-8 w-8 shrink-0 rounded-full border object-cover"
                    />
                  ) : null}
                  <span
                    data-testid="header-brand"
                    title={businessName}
                    className="text-foreground text-label-strong sm:text-title-sm line-clamp-2 min-w-0 break-words"
                  >
                    {businessName}
                  </span>
                </>
              )}
            </div>
          )}

          {/* Right Side: Language Toggle + Share or Cart */}
          <div className="flex shrink-0 items-center gap-2">
            {/* Explicit side-by-side [ EN | FR ] toggle pill */}
            <div
              className={
                isFloatingBanner
                  ? "bg-card flex items-center rounded-full p-0.5 text-xs font-semibold shadow-sm"
                  : "bg-muted flex items-center rounded-full p-0.5 text-xs font-semibold"
              }
              role="group"
              aria-label={dict.switchLanguage}
            >
              <Link
                href={pathForEn}
                prefetch={false}
                aria-label={`EN - ${locale === "fr" ? dict.switchLanguage : "English"}`}
                className={`inline-flex min-h-9 min-w-9 items-center justify-center rounded-full px-2 text-xs transition-colors ${
                  locale === "en"
                    ? isFloatingBanner
                      ? "bg-primary-soft text-primary-soft-foreground font-bold shadow-xs"
                      : "bg-card text-foreground font-bold shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                EN
              </Link>
              <Link
                href={pathForFr}
                prefetch={false}
                aria-label={`FR - ${locale === "en" ? dict.switchLanguage : "Français"}`}
                className={`inline-flex min-h-9 min-w-9 items-center justify-center rounded-full px-2 text-xs transition-colors ${
                  locale === "fr"
                    ? isFloatingBanner
                      ? "bg-primary-soft text-primary-soft-foreground font-bold shadow-xs"
                      : "bg-card text-foreground font-bold shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                FR
              </Link>
            </div>

            {/* Contextual action: search (home), share (info), cart (product/tracking), none elsewhere */}
            {rightAction === "search" && (
              <Button
                variant="unstyled"
                size="none"
                ref={menuSearch?.launcherRef}
                type="button"
                onClick={() => menuSearch?.setOpen(true)}
                aria-label={dict.searchMenu}
                aria-haspopup="dialog"
                data-testid="catalog-search-launcher"
                className={
                  isFloatingBanner
                    ? "bg-card text-foreground hover:bg-card/90 focus-visible:ring-ring flex h-10 w-10 items-center justify-center rounded-full shadow-sm transition-colors focus-visible:ring-2 focus-visible:outline-hidden active:scale-95 motion-reduce:transform-none"
                    : "text-foreground hover:bg-muted focus-visible:ring-ring flex h-11 w-11 items-center justify-center rounded-lg transition-colors focus-visible:ring-2 focus-visible:outline-hidden active:scale-95 motion-reduce:transform-none"
                }
              >
                <Search className="h-5 w-5" aria-hidden="true" />
              </Button>
            )}
            {rightAction === "share" ? (
              <Button
                variant="unstyled"
                size="none"
                type="button"
                onClick={handleShare}
                aria-label={dict.share}
                className="text-primary hover:bg-muted flex h-9 w-9 items-center justify-center rounded-lg transition-colors active:scale-95"
              >
                <Share2 className="h-5 w-5" />
              </Button>
            ) : rightAction === "cart" ? (
              <Link
                href={`/${locale}/cart`}
                data-testid="header-cart-link"
                aria-label={`${dict.cart} - ${effectiveCartCount} ${effectiveCartCount === 1 ? dict.item : dict.items}`}
                className="text-muted-foreground hover:bg-muted hover:text-foreground relative flex h-9 w-9 items-center justify-center rounded-lg transition-colors"
              >
                <ShoppingCart className="h-5 w-5" />
                {effectiveCartCount > 0 && (
                  <span
                    data-testid="header-cart-badge"
                    className="bg-primary text-primary-foreground ring-card text-micro absolute -top-1 -right-1 flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 font-bold tabular-nums shadow-xs ring-2"
                  >
                    {effectiveCartCount}
                  </span>
                )}
              </Link>
            ) : null}
          </div>
        </div>
      </header>

      {hasBanner && bannerUrl && (
        <>
          <div
            data-testid="storefront-banner"
            className="h-storefront-banner relative w-full overflow-hidden"
          >
            <Image
              src={bannerUrl}
              alt=""
              fill
              priority
              sizes="100vw"
              unoptimized={bannerUrl.startsWith("data:")}
              data-testid="storefront-banner-image"
              className="object-cover"
            />
            <div
              ref={setSentinelRef}
              aria-hidden="true"
              data-testid="storefront-banner-sentinel"
              className="pointer-events-none absolute bottom-0 left-0 h-px w-full"
            />
          </div>
          <div
            data-testid="storefront-banner-brand-card"
            className="bg-background relative z-10 -mt-5 w-full rounded-t-lg pt-4 pb-1"
          >
            <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 sm:px-6">
              {logoUrl ? (
                <Image
                  src={logoUrl}
                  alt=""
                  width={44}
                  height={44}
                  sizes="44px"
                  unoptimized={logoUrl.startsWith("data:")}
                  data-testid={isFloatingBanner ? "header-logo" : "banner-brand-logo"}
                  className="border-border h-11 w-11 shrink-0 rounded-full border object-cover shadow-xs"
                />
              ) : null}
              <span
                data-testid={isFloatingBanner ? "header-brand" : "banner-brand-name"}
                title={businessName}
                className="text-foreground text-title-md sm:text-title-lg line-clamp-2 min-w-0 break-words"
              >
                {businessName}
              </span>
            </div>
          </div>
        </>
      )}
    </>
  );
}
