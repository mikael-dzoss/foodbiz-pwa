"use client";

import Link from "next/link";
import Image from "next/image";
import { UtensilsCrossed } from "lucide-react";
import { formatMoney } from "@/domain/formatting/money";
import type { SupportedLocale, StorefrontDictionary } from "@/domain/i18n";
import type { StorefrontProduct } from "@/domain/storefront-product";
import { useCart } from "../context/cart-context";
import { ProductAddButton } from "./product-add-button";

export interface ProductCatalogCardProps {
  product: StorefrontProduct;
  categoryName?: string;
  locale: SupportedLocale;
  dict: StorefrontDictionary;
  lowStockThreshold?: number;
  disabled?: boolean;
  priority?: boolean;
}

export function ProductCatalogCard({
  product,
  locale,
  dict,
  lowStockThreshold = 5,
  disabled = false,
  priority = false,
}: ProductCatalogCardProps) {
  const { getItemQuantity } = useCart();
  const quantity = getItemQuantity(product.id);
  const isOutOfStock = product.stock <= 0;
  const isLowStock = !isOutOfStock && product.stock <= lowStockThreshold;

  return (
    <article
      data-testid={`product-row-${product.id}`}
      className="bg-card hover:bg-muted/30 sm:border-border group relative flex min-h-24 items-center justify-between gap-3 p-3.5 transition-colors duration-150 first:rounded-t-xl last:rounded-b-xl motion-reduce:transition-none sm:rounded-xl sm:border"
    >
      {quantity > 0 && (
        <span
          aria-hidden="true"
          data-testid={`product-cart-badge-${product.id}`}
          className="bg-primary text-primary-foreground border-card text-caption pointer-events-none absolute -top-2 -right-2 z-10 flex h-5 min-w-5 items-center justify-center rounded-full border-2 px-1 font-bold tabular-nums shadow-xs"
        >
          {quantity}
        </span>
      )}
      <span
        className="sr-only"
        aria-live="polite"
        data-testid={`product-cart-badge-status-${product.id}`}
      >
        {quantity > 0 ? dict.inCartNow.replace("{count}", String(quantity)) : ""}
      </span>
      {/* Left column: Name, Price, 2-line Clamped Description, Stock state */}
      <div className="min-w-0 flex-1 pr-2">
        <h3 className="text-label-md text-foreground">
          <Link
            href={`/${locale}/p/${product.id}`}
            data-testid={`product-link-${product.id}`}
            className="hover:text-primary focus-visible:ring-ring rounded-xs transition-colors duration-150 after:absolute after:inset-0 focus-visible:ring-2 focus-visible:outline-hidden motion-reduce:transition-none"
          >
            {product.name}
          </Link>
        </h3>

        <p className="text-primary mt-0.5 text-sm font-semibold tabular-nums">
          {formatMoney(product.price, locale)}
        </p>

        {product.description && (
          <p className="text-muted-foreground mt-1 line-clamp-2 text-xs leading-relaxed">
            {product.description}
          </p>
        )}

        {isOutOfStock && (
          <span
            data-testid={`product-out-of-stock-${product.id}`}
            className="bg-muted text-muted-foreground text-caption mt-1.5 inline-block rounded-full px-2 py-0.5 font-semibold"
          >
            {dict.outOfStock}
          </span>
        )}

        {isLowStock && (
          <span
            data-testid={`product-low-stock-${product.id}`}
            className="bg-warning-soft text-warning-soft-foreground text-caption mt-1.5 inline-block rounded-full px-2 py-0.5 font-semibold"
          >
            {product.stock} {dict.unitsLeft}
          </span>
        )}
      </div>

      {/* Right column: Square rounded image + round icon-only "+" button in bottom-right corner */}
      <div className="bg-muted border-border relative aspect-square h-24 w-24 shrink-0 overflow-hidden rounded-lg border">
        <Link
          href={`/${locale}/p/${product.id}`}
          data-testid={`product-image-link-${product.id}`}
          tabIndex={-1}
          aria-hidden="true"
          className="relative block h-full w-full"
        >
          {product.imageUrl ? (
            <Image
              src={product.imageUrl}
              alt={product.name}
              fill
              priority={priority}
              sizes="96px"
              unoptimized={product.imageUrl.startsWith("data:")}
              className="object-cover transition-transform duration-150 group-hover:scale-105 motion-reduce:transition-none"
            />
          ) : (
            <div
              data-testid={`product-image-placeholder-${product.id}`}
              className="text-muted-foreground flex h-full w-full items-center justify-center"
            >
              <UtensilsCrossed className="h-6 w-6 opacity-40" />
            </div>
          )}
        </Link>

        <ProductAddButton
          product={product}
          dict={dict}
          disabled={disabled}
          size="compact"
          data-testid={`add-to-cart-${product.id}`}
        />
      </div>
    </article>
  );
}
