import type { DeliveryMethod, ServiceType } from "./order";

export interface PricingLineItem {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  totalPrice?: number;
}

export interface MinimumOrderAmountError {
  ok: false;
  code: "MINIMUM_ORDER_AMOUNT";
  message: string;
  subtotal: number;
  minimumOrderAmount: number;
  shortfall: number;
}

export interface OrderTotalsSuccess {
  ok: true;
  subtotal: number;
  /** Standard delivery fee (0 for every other service type or method). */
  deliveryFee: number;
  /** Collection point fee (collection point deliveries, 0 otherwise). */
  collectionPointFee: number;
  total: number;
  items: Array<Required<PricingLineItem>>;
}

export type OrderTotalsResult = OrderTotalsSuccess | MinimumOrderAmountError;

export interface CalculateOrderTotalsInput {
  items: readonly PricingLineItem[];
  serviceType: ServiceType;
  /** Required to tell a standard delivery from a collection point; absent counts as standard. */
  deliveryMethod?: DeliveryMethod | null;
  deliveryFee?: number;
  /** Fee of the chosen collection point; only counted for `collection_point` deliveries. */
  collectionPointFee?: number;
  minimumOrderAmount?: number;
}

/**
 * Calculates the line total in integer cents for an item given quantity and tax-inclusive unit price.
 */
export function calculateOrderItemTotal(quantity: number, unitPrice: number): number {
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new Error("Quantity must be a non-negative integer.");
  }
  if (!Number.isInteger(unitPrice) || unitPrice < 0) {
    throw new Error("Unit price must be a non-negative integer in cents.");
  }
  return quantity * unitPrice;
}

/**
 * Computes order subtotal, delivery fee (standard delivery only), collection point fee (collection point only), and total in integer cents,
 * enforcing minimum order amount on the food subtotal.
 */
export function calculateOrderTotals(input: CalculateOrderTotalsInput): OrderTotalsResult {
  const normalizedItems: Array<Required<PricingLineItem>> = input.items.map((item) => {
    const totalPrice =
      item.totalPrice !== undefined
        ? item.totalPrice
        : calculateOrderItemTotal(item.quantity, item.unitPrice);

    return {
      productId: item.productId,
      productName: item.productName,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      totalPrice,
    };
  });

  const subtotal = normalizedItems.reduce((sum, item) => sum + item.totalPrice, 0);
  const isDelivery = input.serviceType === "delivery";
  const isCollectionPoint = isDelivery && input.deliveryMethod === "collection_point";
  const deliveryFee = isDelivery && !isCollectionPoint ? Math.max(0, input.deliveryFee ?? 0) : 0;
  const collectionPointFee = isCollectionPoint ? Math.max(0, input.collectionPointFee ?? 0) : 0;
  const minimumOrderAmount = input.minimumOrderAmount ?? 0;

  if (minimumOrderAmount > 0 && subtotal < minimumOrderAmount) {
    return {
      ok: false,
      code: "MINIMUM_ORDER_AMOUNT",
      message: `Minimum order amount is ${minimumOrderAmount} cents (€${(minimumOrderAmount / 100).toFixed(2)}). Current subtotal is ${subtotal} cents (€${(subtotal / 100).toFixed(2)}).`,
      subtotal,
      minimumOrderAmount,
      shortfall: minimumOrderAmount - subtotal,
    };
  }

  const total = subtotal + deliveryFee + collectionPointFee;

  return {
    ok: true,
    subtotal,
    deliveryFee,
    collectionPointFee,
    total,
    items: normalizedItems,
  };
}

export interface OrderTotalBreakdown {
  /** Pre-tax food subtotal (cents). */
  subtotal: number;
  /** Included food VAT portion (cents, 10% of the food total). */
  includedTax: number;
  /** Delivery or collection point fee (cents, 0 when none). */
  feeCents: number;
  /** Grand total charged on the order (cents). */
  totalAmount: number;
}

/**
 * Splits a tax-inclusive order total (in cents) into pre-tax food subtotal, included VAT (10% of
 * the food portion) and the fee (delivery or collection point; already included in
 * `totalAmount`, never taxed as food).
 */
export function splitOrderTotal(totalAmount: number, feeCents: number = 0): OrderTotalBreakdown {
  const safeFee = Math.max(0, feeCents);
  const foodTotal = Math.max(0, totalAmount - safeFee);
  const includedTax = Math.round(foodTotal * 0.1 * 100) / 100;
  const subtotal = foodTotal - includedTax;
  return { subtotal, includedTax, feeCents: safeFee, totalAmount };
}

/**
 * The fee an order carries (delivery or collection point): the part of its total that is not item
 * lines. Orders store only the total, so the fee is derived from the lines.
 */
export function orderFeeCents(
  totalAmount: number,
  items: readonly { readonly totalPrice: number }[],
): number {
  return Math.max(0, totalAmount - items.reduce((sum, item) => sum + item.totalPrice, 0));
}
