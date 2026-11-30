import { z } from "zod";
import {
  isoDateSchema,
  isoDateTimeSchema,
  moneySchema,
  timeHHMMSchema,
  uuidSchema,
} from "./common";
import { type Guest, guestNameSchema, isValidPhoneNumber } from "./guest";
import { deliveryPostcodeSchema } from "./delivery-postcode";

export const orderStatusSchema = z.enum([
  "NEW",
  "CONFIRMED",
  "PREPARING",
  "READY",
  "COMPLETED",
  "CANCELLED",
]);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

export const paidStatusSchema = z.enum(["paid", "unpaid", "refunded"]);
export type PaidStatus = z.infer<typeof paidStatusSchema>;

// Recommendation: While constrained strictly to 'pickup' and 'delivery' for current dark kitchen operations,
// future evolutions can transition service types into a configurable inventory in manager settings (service type
// toolkit: add, edit, delete, default 'undefined' fallback) with dynamic tenant-level custom fulfillment modes.
export const serviceTypeSchema = z.enum(["pickup", "delivery"]);
export type ServiceType = z.infer<typeof serviceTypeSchema>;

/**
 * Read-side service type: every value of the database enum `order_service_type`. `dine-in` exists
 * in the database but is not a product feature, so input schemas keep using `serviceTypeSchema`;
 * reading must still tolerate a row carrying it instead of throwing for the whole order list.
 */
export const storedServiceTypeSchema = z.enum(["pickup", "delivery", "dine-in"]);
export type StoredServiceType = z.infer<typeof storedServiceTypeSchema>;

/**
 * How a delivery order reaches the customer: `standard` (to an address) or `collection_point`
 * (the business delivers to a relay where the customer collects). Set exactly when
 * `serviceType` is `delivery` (database enum `order_delivery_method`).
 */
export const deliveryMethodSchema = z.enum(["standard", "collection_point"]);
export type DeliveryMethod = z.infer<typeof deliveryMethodSchema>;

export interface FulfilmentInput {
  readonly serviceType?: unknown;
  readonly deliveryMethod?: unknown;
  readonly collectionPointId?: unknown;
  readonly deliveryAddress?: unknown;
  readonly deliveryPostcode?: unknown;
}

export interface FulfilmentIssue {
  readonly path: "deliveryMethod" | "collectionPointId" | "deliveryAddress" | "deliveryPostcode";
  readonly message: string;
}

/**
 * Cross-field fulfilment rules shared by checkout, manual orders and the repository input:
 * a delivery needs a method; a collection point id only goes with `collection_point` (and is
 * required there); an address only goes with `standard`; pickup and dine-in carry none of them.
 */
export function fulfilmentIssues(data: FulfilmentInput): FulfilmentIssue[] {
  const issues: FulfilmentIssue[] = [];
  const hasPoint = data.collectionPointId != null && data.collectionPointId !== "";
  const hasAddress = typeof data.deliveryAddress === "string" && data.deliveryAddress.trim() !== "";
  const postcode = typeof data.deliveryPostcode === "string" ? data.deliveryPostcode.trim() : "";
  if (data.serviceType === "delivery") {
    if (data.deliveryMethod == null) {
      issues.push({
        path: "deliveryMethod",
        message: "A delivery method is required for delivery",
      });
      return issues;
    }
  } else if (data.deliveryMethod != null) {
    issues.push({
      path: "deliveryMethod",
      message: "A delivery method is only valid for delivery orders",
    });
  }
  if (data.deliveryMethod === "collection_point") {
    if (data.serviceType === "delivery" && !hasPoint) {
      issues.push({ path: "collectionPointId", message: "A collection point is required" });
    }
  } else if (hasPoint) {
    issues.push({
      path: "collectionPointId",
      message: "A collection point is only valid for collection point deliveries",
    });
  }
  if (hasAddress && data.deliveryMethod !== "standard") {
    issues.push({
      path: "deliveryAddress",
      message: "A delivery address is only valid for standard delivery",
    });
  }
  if (postcode && data.deliveryMethod !== "standard") {
    issues.push({
      path: "deliveryPostcode",
      message: "A delivery postcode is only valid for standard delivery",
    });
  } else if (postcode && !deliveryPostcodeSchema.safeParse(postcode).success) {
    issues.push({ path: "deliveryPostcode", message: "Postcode must contain exactly 5 digits" });
  }
  return issues;
}

/** Key of `business_settings.service_types` that switches a service type / delivery method on. */
export function serviceTypeSettingKey(
  serviceType: ServiceType,
  deliveryMethod: DeliveryMethod | null | undefined,
): "pickup" | "standardDelivery" | "collectionPoint" {
  if (serviceType === "pickup") return "pickup";
  return deliveryMethod === "collection_point" ? "collectionPoint" : "standardDelivery";
}

export const channelSchema = z.enum(["storefront", "phone", "whatsapp", "in-person"]);
export type Channel = z.infer<typeof channelSchema>;

export const paymentPreferenceSchema = z.enum(["revolut", "wero", "on_handover"]);
export type PaymentPreference = z.infer<typeof paymentPreferenceSchema>;

export const paymentMethodSchema = z.enum(["cash", "card", "revolut", "wero"]);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const orderStatusEventSchema = z.object({
  status: orderStatusSchema,
  timestamp: isoDateTimeSchema,
  note: z.string().trim().optional().nullable(),
});
export type OrderStatusEvent = z.infer<typeof orderStatusEventSchema>;

export const orderItemSchema = z.object({
  id: uuidSchema.optional(),
  productId: uuidSchema,
  productName: z.string().trim().min(1),
  quantity: z.number().int().min(1),
  unitPrice: moneySchema,
  totalPrice: moneySchema,
});

export type OrderItem = z.infer<typeof orderItemSchema>;

/** Where a collection point order is collected; `id` is null once the point was deleted (the snapshot stays). */
export const orderCollectionPointSchema = z.object({
  id: uuidSchema.nullable(),
  name: z.string().trim().min(1),
  address: z.string().trim().min(1).nullable(),
});
export type OrderCollectionPoint = z.infer<typeof orderCollectionPointSchema>;

export const orderSchema = z.object({
  id: uuidSchema,
  businessId: uuidSchema,
  orderNumber: z.number().int().positive().optional(),
  // The guest's name is resolved via guestId (single source of truth), never stored on the order.
  guestId: uuidSchema,
  // Audit only, never displayed as the customer name: filled when the submitted name differs from
  // the stored guest name and the caller was not allowed to rename the guest.
  submittedName: z.string().optional().nullable(),
  serviceType: storedServiceTypeSchema,
  /** Set exactly when `serviceType` is `delivery`. */
  deliveryMethod: deliveryMethodSchema.nullable().optional(),
  channel: channelSchema,
  status: orderStatusSchema,
  paid: paidStatusSchema,
  paymentPreference: paymentPreferenceSchema,
  paymentMethod: paymentMethodSchema.optional().nullable(),
  paidAt: isoDateTimeSchema.optional().nullable(),
  refundedAt: isoDateTimeSchema.optional().nullable(),
  requestedDate: isoDateSchema,
  requestedTime: timeHHMMSchema.optional().nullable(),
  items: z.array(orderItemSchema).min(1),
  totalAmount: moneySchema,
  trackingToken: z.string().trim().optional(),
  cancellationReason: z.string().trim().optional().nullable(),
  notes: z.string().trim().optional().nullable(),
  deliveryAddress: z.string().trim().optional().nullable(),
  deliveryPostcode: deliveryPostcodeSchema.optional().nullable(),
  /** Collection point snapshot (collection point deliveries only). */
  collectionPoint: orderCollectionPointSchema.nullable().optional(),
  /** Collection point fee stored on the order (cents, already part of `totalAmount`). */
  collectionPointFeeCents: moneySchema.optional(),
  statusHistory: z.array(orderStatusEventSchema).optional(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

export type Order = z.infer<typeof orderSchema>;

/** Public tracking: where to collect a pickup or collection point order (`name` is null for the shop), null otherwise. */
export const publicCollectionPointSchema = z.object({
  name: z.string().trim().min(1).nullable(),
  address: z.string().trim().min(1).nullable(),
});
export type PublicCollectionPoint = z.infer<typeof publicCollectionPointSchema>;

// Public lookups must strip private fields, including nested item identifiers.
export const publicOrderSchema = orderSchema
  .pick({
    businessId: true,
    orderNumber: true,
    serviceType: true,
    deliveryMethod: true,
    status: true,
    paid: true,
    paymentPreference: true,
    requestedDate: true,
    requestedTime: true,
    totalAmount: true,
    cancellationReason: true,
    deliveryAddress: true,
    deliveryPostcode: true,
    createdAt: true,
  })
  .extend({
    collectionPoint: publicCollectionPointSchema.nullable().optional(),
    items: z.array(
      orderItemSchema.pick({
        productName: true,
        quantity: true,
        unitPrice: true,
        totalPrice: true,
      }),
    ),
  });
export type PublicOrder = z.infer<typeof publicOrderSchema>;

/**
 * Public-tracking delivery address rule: expose the address only for delivery orders,
 * returning `null` for other service types or blank values.
 */

/** Display form for a structured standard-delivery address. */
export function deliveryAddressWithPostcode(
  address: string | null | undefined,
  postcode: string | null | undefined,
): string | null {
  const parts = [address?.trim(), postcode?.trim()].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(", ") : null;
}

export function publicDeliveryAddress(
  serviceType: unknown,
  deliveryAddress: unknown,
): string | null {
  if (serviceType !== "delivery" || typeof deliveryAddress !== "string") return null;
  const trimmed = deliveryAddress.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Public-tracking "where to collect" rule: pickup orders expose the shop (null `name`, shop
 * address) and collection point orders their snapshot; standard deliveries and other service types
 * return `null`.
 */
export function publicCollectionPoint(
  serviceType: unknown,
  deliveryMethod: unknown,
  name: unknown,
  address: unknown,
): PublicCollectionPoint | null {
  const isCollectionPoint = serviceType === "delivery" && deliveryMethod === "collection_point";
  if (serviceType !== "pickup" && !isCollectionPoint) return null;
  const clean = (value: unknown) =>
    typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
  return { name: isCollectionPoint ? clean(name) : null, address: clean(address) };
}

/** Read model: an order with its guest's current name resolved via guestId. */
export type NamedOrder = Order & { readonly guestName: string };

export const UNKNOWN_GUEST_NAME = "Unknown guest";

/** Resolves each order's guest name from the guest list (the name is never stored on the order). */
export function attachGuestNames(
  orders: readonly Order[],
  guests: readonly Pick<Guest, "id" | "name">[],
): NamedOrder[] {
  const names = new Map(guests.map((g) => [g.id, g.name]));
  return orders.map((o) => ({ ...o, guestName: names.get(o.guestId) ?? UNKNOWN_GUEST_NAME }));
}

export const manualOrderItemInputSchema = z.object({
  productId: uuidSchema,
  quantity: z.number().int().min(1),
});
export type ManualOrderItemInput = z.infer<typeof manualOrderItemInputSchema>;

export const manualOrderInputSchema = z
  .object({
    guestPhone: z
      .string()
      .trim()
      .min(1)
      .refine((v) => isValidPhoneNumber(v), "Invalid phone number"),
    guestName: guestNameSchema,
    // Explicit manager intent to overwrite the stored name of a matched guest.
    updateGuestName: z.boolean().default(false),
    deliveryAddress: z.string().trim().optional().nullable(),
    deliveryPostcode: deliveryPostcodeSchema.optional().nullable(),
    serviceType: serviceTypeSchema,
    deliveryMethod: deliveryMethodSchema.nullable().optional(),
    channel: channelSchema,
    isAsap: z.boolean().default(true),
    requestedDate: isoDateSchema.optional(),
    requestedTime: timeHHMMSchema.optional().nullable(),
    notes: z.string().trim().optional().nullable(),
    paymentPreference: paymentPreferenceSchema.default("on_handover"),
    /** Chosen collection point (`collection_point` deliveries only). */
    collectionPointId: uuidSchema.nullable().optional(),
    items: z.array(manualOrderItemInputSchema).min(1),
  })
  .superRefine((data, ctx) => {
    for (const issue of fulfilmentIssues(data)) {
      ctx.addIssue({ code: "custom", path: [issue.path], message: issue.message });
    }
  });
export type ManualOrderInput = z.infer<typeof manualOrderInputSchema>;

export const updateOrderStatusInputSchema = z.object({
  orderId: uuidSchema,
  nextStatus: orderStatusSchema,
  reason: z.string().trim().optional().nullable(),
});
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusInputSchema>;

export const recordRefundInputSchema = z.object({
  orderId: uuidSchema,
  reason: z.string().trim().optional().nullable(),
});
export type RecordRefundInput = z.infer<typeof recordRefundInputSchema>;

/** Mirrors the limit enforced by `place_order` in the database (300 characters). */
export const MAX_DELIVERY_ADDRESS_LENGTH = 300;

export const placeOrderRepoItemInputSchema = z.object({
  productId: uuidSchema,
  quantity: z.number().int().min(1),
});
export type PlaceOrderRepoItemInput = z.infer<typeof placeOrderRepoItemInputSchema>;

export const placeOrderRepoInputSchema = z
  .object({
    guestName: guestNameSchema,
    guestPhone: z
      .string()
      .trim()
      .min(1)
      .refine((v) => isValidPhoneNumber(v), "Invalid phone number"),
    serviceType: serviceTypeSchema,
    deliveryMethod: deliveryMethodSchema.nullable().optional(),
    channel: channelSchema,
    requestedDate: isoDateSchema,
    requestedTime: timeHHMMSchema.optional().nullable(),
    items: z.array(placeOrderRepoItemInputSchema).min(1),
    paymentPreference: paymentPreferenceSchema.optional(),
    deliveryAddress: z.string().trim().max(MAX_DELIVERY_ADDRESS_LENGTH).optional().nullable(),
    deliveryPostcode: deliveryPostcodeSchema.optional().nullable(),
    notes: z.string().trim().max(500).optional().nullable(),
    allowRename: z.boolean().optional(),
    /** Chosen collection point (`collection_point` deliveries only). */
    collectionPointId: uuidSchema.nullable().optional(),
    /**
     * ASAP order ("as soon as possible"): storefront placement is refused while the shop is closed.
     * Defaults to false (a scheduled order on `requestedDate`/`requestedTime`).
     */
    isAsap: z.boolean().optional(),
    /**
     * Client-generated uuid. A repeated call with the same key (per business) returns the original
     * order instead of creating a second one and does not touch stock again.
     */
    idempotencyKey: uuidSchema.optional(),
  })
  .superRefine((data, ctx) => {
    for (const issue of fulfilmentIssues(data)) {
      ctx.addIssue({ code: "custom", path: [issue.path], message: issue.message });
    }
  });
export type PlaceOrderRepoInput = z.infer<typeof placeOrderRepoInputSchema>;

export const placedOrderSummarySchema = z.object({
  orderId: uuidSchema,
  orderNumber: z.number().int().positive(),
  trackingToken: z.string().trim().min(1),
  submittedName: z.string().optional().nullable(),
  totalAmount: moneySchema,
  /** True when the idempotency key matched an existing order (nothing was created or reserved). */
  replayed: z.boolean().optional(),
});
export type PlacedOrderSummary = z.infer<typeof placedOrderSummarySchema>;

export const cancelOrderResultSchema = z.object({
  orderId: uuidSchema,
  status: orderStatusSchema,
  cancellationReason: z.string().trim().optional().nullable(),
});
export type CancelOrderResult = z.infer<typeof cancelOrderResultSchema>;

export const orderPaymentInputSchema = z.object({
  paymentMethod: paymentMethodSchema,
  /** "Mark paid and complete": the order must be READY and becomes COMPLETED in the same step. */
  markCompleted: z.boolean().optional(),
});
export type OrderPaymentInput = z.infer<typeof orderPaymentInputSchema>;

export const orderStatusTransitionInputSchema = z.object({
  /** Optimistic concurrency: the status the caller saw. A different current status is a conflict. */
  expectedStatus: orderStatusSchema,
  nextStatus: orderStatusSchema,
  reason: z.string().trim().optional().nullable(),
});
export type OrderStatusTransitionInput = z.infer<typeof orderStatusTransitionInputSchema>;

/** Lines of an item replacement carry only a product and a quantity: names and prices come from the catalog. */
export const replaceOrderItemInputSchema = z.object({
  productId: uuidSchema,
  quantity: z.number().int().min(1).max(9999),
});
export type ReplaceOrderItemInput = z.infer<typeof replaceOrderItemInputSchema>;

/** `ORDER_STATE_CONFLICT`: the order is not in the state the call expected or needs. */
export class OrderRepoError extends Error {
  readonly code: string;
  readonly lineErrors?: Record<string, string>;

  constructor(
    message: string,
    code: string = "INTERNAL_ERROR",
    lineErrors?: Record<string, string>,
  ) {
    super(message);
    this.name = "OrderRepoError";
    this.code = code;
    this.lineErrors = lineErrors;
  }
}
