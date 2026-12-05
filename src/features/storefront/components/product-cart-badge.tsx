"use client";

import { useCart } from "../context/cart-context";

export interface ProductCartBadgeProps {
  productId: string;
  inCartNowTemplate: string;
}

export function ProductCartBadge({ productId, inCartNowTemplate }: ProductCartBadgeProps) {
  const { getItemQuantity } = useCart();
  const quantity = getItemQuantity(productId);

  return (
    <>
      {quantity > 0 && (
        <span
          aria-hidden="true"
          data-testid={`product-cart-badge-${productId}`}
          className="bg-primary text-primary-foreground border-card text-caption pointer-events-none absolute -top-2 -right-2 z-10 flex h-5 min-w-5 items-center justify-center rounded-full border-2 px-1 font-bold tabular-nums shadow-xs"
        >
          {quantity}
        </span>
      )}
      <span
        className="sr-only"
        aria-live="polite"
        data-testid={`product-cart-badge-status-${productId}`}
      >
        {quantity > 0 ? inCartNowTemplate.replace("{count}", String(quantity)) : ""}
      </span>
    </>
  );
}
