import type { SupportedLocale, StorefrontDictionary } from "@/domain/i18n/types";
import type { StorefrontCatalogData } from "../catalog-data";
import { ServiceToggleHeader } from "./service-toggle-header";
import { FeaturedCarousel } from "./featured-carousel";
import { ProductCatalogCard } from "./product-catalog-card";
import { CatalogSearchAndCart, CatalogStickyNav } from "./catalog-client-overlays";

export interface StorefrontCatalogViewProps {
  catalog: StorefrontCatalogData;
  locale: SupportedLocale;
  dict: StorefrontDictionary;
}

export function StorefrontCatalogView({ catalog, locale, dict }: StorefrontCatalogViewProps) {
  const groupedCategories = catalog.groupedCategories;
  const hasAnyProducts = groupedCategories.some((g) => g.products.length > 0);
  const hasFeatured = catalog.featuredProducts.length > 0;
  const navItems = [
    ...(hasFeatured ? [{ id: "featured", label: dict.featuredItems }] : []),
    ...groupedCategories.map((g) => ({ id: g.id, label: g.name })),
  ];

  return (
    <div className="flex flex-col pb-6">
      {/* Semantic Accessible Heading for SEO & Screen Readers (Brand shown in TopAppBar per Stitch) */}
      <h1 className="sr-only">{catalog.business.name}</h1>

      {/* Sticky Category Bar (Stitch C-01b): shown only once first category title has scrolled past */}
      <CatalogStickyNav
        items={navItems}
        hasAnyProducts={hasAnyProducts}
        menuTitle={dict.menu}
        menuSubtitle={catalog.openingHoursText}
        menuLabel={dict.browseCategories}
        dismissLabel={dict.dismiss}
      />

      {/* Live Store Status & Service Mode Toggle Header (Stitch C-01) */}
      <ServiceToggleHeader
        isAcceptingOrders={catalog.isAcceptingOrders}
        isOpen={catalog.isOpen}
        orderTimingScheduled={catalog.settings?.orderTimingScheduled ?? true}
        openingHoursText={catalog.openingHoursText}
        businessName={catalog.business.name}
        businessAddress={catalog.business.address}
        standardDeliveryEnabled={catalog.standardDeliveryEnabled}
        collectionPoints={catalog.collectionPoints}
        settings={catalog.settings}
        locale={locale}
        dict={dict}
      />

      {/* Catalog Grouped by Category (Stitch C-01 / C-01b) */}
      {hasAnyProducts ? (
        <div className="flex flex-col gap-6">
          <FeaturedCarousel
            products={catalog.featuredProducts}
            locale={locale}
            dict={dict}
            disabled={!catalog.isAcceptingOrders}
            isSentinel={hasFeatured}
          />
          {groupedCategories.map((group, groupIdx) => (
            <section
              key={group.id}
              id={`category-section-${group.id}`}
              aria-labelledby={`category-heading-${group.id}`}
            >
              <div
                data-testid={groupIdx === 0 && !hasFeatured ? "category-nav-sentinel" : undefined}
                className="mb-2 flex min-h-11 items-center justify-between gap-2"
              >
                <div className="flex items-baseline gap-2">
                  <h2
                    id={`category-heading-${group.id}`}
                    tabIndex={-1}
                    className="text-title-sm text-foreground scroll-mt-28 focus:outline-hidden"
                  >
                    {group.name}
                  </h2>
                  <span className="text-muted-foreground text-xs font-medium tabular-nums">
                    {group.products.length} {group.products.length === 1 ? dict.item : dict.items}
                  </span>
                </div>
              </div>

              <div
                data-testid={`category-group-${group.id}`}
                className="border-border bg-card divide-border divide-y rounded-xl border sm:grid sm:grid-cols-2 sm:gap-3 sm:divide-y-0 sm:border-0 sm:bg-transparent lg:grid-cols-3"
              >
                {group.products.map((product, productIdx) => (
                  <ProductCatalogCard
                    key={product.id}
                    product={product}
                    categoryName={group.name}
                    locale={locale}
                    dict={dict}
                    lowStockThreshold={catalog.settings?.lowStockThreshold ?? 5}
                    disabled={!catalog.isAcceptingOrders}
                    priority={groupIdx === 0 && productIdx < 2}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="border-border bg-card my-8 flex flex-col items-center justify-center rounded-xl border p-8 text-center">
          <p className="text-foreground text-sm font-semibold">{dict.noProductsInCategory}</p>
        </div>
      )}

      {/* Full-Screen Menu Search Overlay & Floating Bottom Cart Bar */}
      <CatalogSearchAndCart
        groupedCategories={groupedCategories}
        businessName={catalog.business.name}
        lowStockThreshold={catalog.settings?.lowStockThreshold ?? 5}
        minOrderAmount={catalog.settings?.minOrderAmount}
        isAcceptingOrders={catalog.isAcceptingOrders}
        locale={locale}
        dict={dict}
      />
    </div>
  );
}
