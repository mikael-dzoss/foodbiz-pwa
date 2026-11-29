import { z } from "zod";

import { isoDateTimeSchema, uuidSchema } from "./common";
import {
  DAY_KEYS,
  weeklyHoursSchema,
  type HoursException,
  type OpeningSchedule,
  type WeeklyHours,
} from "./opening-hours";

/** Mirrored in `collection_points` constraints (migrations 20260101000035 and 20260101000037). */
export const MAX_COLLECTION_POINTS = 20;
export const MAX_COLLECTION_POINT_FEE_CENTS = 10_000;

const nameSchema = z.string().trim().min(1, "Name is required").max(80);
const descriptionSchema = z.string().trim().max(200).nullable();
const addressSchema = z.string().trim().min(1, "Address is required").max(200);
const postcodeSchema = z
  .string()
  .trim()
  .regex(/^\d{5}$/, "Postcode must be 5 digits");
const feeCentsSchema = z.number().int().min(0).max(MAX_COLLECTION_POINT_FEE_CENTS);

export const collectionPointSchema = z.object({
  id: uuidSchema,
  businessId: uuidSchema,
  name: nameSchema,
  description: descriptionSchema,
  address: addressSchema,
  postcode: postcodeSchema,
  /** 0 means free. */
  feeCents: feeCentsSchema,
  /** null: no hours of its own (the business hours apply). Exceptions come from the business only. */
  weeklyHours: weeklyHoursSchema.nullable(),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

export type CollectionPoint = z.infer<typeof collectionPointSchema>;

export const createCollectionPointSchema = z.object({
  name: nameSchema,
  description: descriptionSchema.optional().default(null),
  address: addressSchema,
  postcode: postcodeSchema,
  feeCents: feeCentsSchema.default(0),
  weeklyHours: weeklyHoursSchema.nullable().optional().default(null),
  isActive: z.boolean().default(true),
});

export type CreateCollectionPoint = z.infer<typeof createCollectionPointSchema>;

export const updateCollectionPointSchema = z
  .object({
    id: uuidSchema,
    name: nameSchema.optional(),
    description: descriptionSchema.optional(),
    address: addressSchema.optional(),
    postcode: postcodeSchema.optional(),
    feeCents: feeCentsSchema.optional(),
    weeklyHours: weeklyHoursSchema.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine(({ id: _id, ...patch }) => Object.values(patch).some((value) => value !== undefined), {
    error: "Nothing to update",
  });

export type UpdateCollectionPoint = z.infer<typeof updateCollectionPointSchema>;

export const reorderCollectionPointsSchema = z.object({
  ids: z
    .array(uuidSchema)
    .min(1)
    .max(MAX_COLLECTION_POINTS)
    .refine((ids) => new Set(ids).size === ids.length, { error: "Duplicate location ids" }),
});

export type ReorderCollectionPoints = z.infer<typeof reorderCollectionPointsSchema>;

/** True when at least one collection point is active (a point can only be offered then). */
export function hasActiveCollectionPoint(
  points: readonly Pick<CollectionPoint, "isActive">[],
): boolean {
  return points.some((point) => point.isActive);
}

/** Public fields of an active location, as shown on the storefront. */
export type StorefrontCollectionPoint = Pick<
  CollectionPoint,
  "id" | "name" | "description" | "address" | "postcode" | "feeCents" | "weeklyHours" | "sortOrder"
>;

const NO_STOREFRONT_COLLECTION_POINTS: readonly StorefrontCollectionPoint[] = [];

/**
 * Storefront collection points that may be offered to customers: empty unless
 * the service toggle is explicitly enabled (`true`) and at least one active point exists.
 */
export function filterOfferedCollectionPoints(
  serviceEnabled: boolean | null | undefined,
  activePoints: readonly StorefrontCollectionPoint[],
): readonly StorefrontCollectionPoint[] {
  return serviceEnabled === true && activePoints.length > 0
    ? activePoints
    : NO_STOREFRONT_COLLECTION_POINTS;
}

export function toStorefrontCollectionPoint(location: CollectionPoint): StorefrontCollectionPoint {
  return {
    id: location.id,
    name: location.name,
    description: location.description,
    address: location.address,
    postcode: location.postcode,
    feeCents: location.feeCents,
    weeklyHours: location.weeklyHours,
    sortOrder: location.sortOrder,
  };
}

/**
 * Opening schedule that applies to a relay collection point. Mirrors `public.collection_point_schedule_hours`
 * (20260101000037):
 * - location without hours of its own: the business schedule unchanged;
 * - otherwise the location weekly hours with every weekday the business has closed (an empty day
 *   in its weekly hours) emptied, and only the business CLOSED exceptions (empty ranges), never its
 *   special-hours ones. A business without weekly hours closes no weekday.
 */
export function collectionPointScheduleFor(
  business: OpeningSchedule,
  locationWeekly: WeeklyHours | null,
): OpeningSchedule {
  if (locationWeekly === null) return business;
  const businessWeekly = business.weekly;
  const weekly = Object.fromEntries(
    DAY_KEYS.map((day) => [
      day,
      businessWeekly !== null && businessWeekly[day].length === 0 ? [] : locationWeekly[day],
    ]),
  ) as WeeklyHours;
  const exceptions: HoursException[] = business.exceptions.filter((ex) => ex.ranges.length === 0);
  return { weekly, exceptions };
}

/** Google Maps search link for a physical address, or null when the address is empty. */
export function buildDirectionsUrl(address: string | null | undefined): string | null {
  const trimmed = address?.trim();
  if (!trimmed) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmed)}`;
}

export type ResolvedFulfilmentDisplay =
  | {
      readonly kind: "pickup" | "collection_point";
      readonly name: string;
      readonly address: string | null;
      readonly directionsUrl: string | null;
    }
  | {
      readonly kind: "standard";
      readonly name: null;
      readonly address: string | null;
      readonly directionsUrl: null;
    };

/**
 * Where an order is fulfilled, for display:
 * - pickup: the shop (name and address);
 * - delivery / collection_point: the collection point snapshot (a missing name falls back to the
 *   shop label so a deleted point never renders blank);
 * - delivery / standard: the delivery address (no directions link);
 * - other service types: null.
 */
export function resolveFulfilmentDisplay(
  serviceType: string,
  deliveryMethod: string | null | undefined,
  collectionPoint:
    { readonly name?: string | null; readonly address?: string | null } | null | undefined,
  shop: { readonly name?: string | null; readonly address?: string | null } | undefined,
  deliveryAddress: string | null | undefined,
  fallbackShopLabel: string,
): ResolvedFulfilmentDisplay | null {
  if (serviceType === "delivery" && deliveryMethod === "collection_point") {
    const name = collectionPoint?.name?.trim() || fallbackShopLabel;
    const address = collectionPoint?.address?.trim() || null;
    return { kind: "collection_point", name, address, directionsUrl: buildDirectionsUrl(address) };
  }
  if (serviceType === "delivery") {
    const address = deliveryAddress?.trim() || null;
    return { kind: "standard", name: null, address, directionsUrl: null };
  }
  if (serviceType === "pickup") {
    const address = shop?.address?.trim() || null;
    return {
      kind: "pickup",
      name: shop?.name?.trim() || fallbackShopLabel,
      address,
      directionsUrl: buildDirectionsUrl(address),
    };
  }
  return null;
}
