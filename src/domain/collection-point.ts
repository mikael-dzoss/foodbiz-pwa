import { z } from "zod";

import { isoDateTimeSchema, uuidSchema } from "./common";
import { formatMoney } from "./formatting/money";
import type { SupportedLocale } from "./i18n/types";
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

/** Settings needed to resolve an effective collection point fee. */
export interface CollectionPointFeeOverride {
  readonly collectionPointFeeOverrideEnabled?: boolean;
  readonly collectionPointFeeOverrideCents?: number;
}

/** Resolves the fee charged for a point, while leaving its stored per-point fee untouched. */
export function resolveCollectionPointFee(
  pointFeeCents: number,
  settings: CollectionPointFeeOverride | null | undefined,
): number {
  return settings?.collectionPointFeeOverrideEnabled === true
    ? Math.max(0, settings.collectionPointFeeOverrideCents ?? 0)
    : pointFeeCents;
}

/** Public coordinates in WGS84 degrees. */
export interface GeoPoint {
  readonly lat: number;
  readonly lng: number;
}

/** Public fields of an active location, as shown on the storefront. */
export type StorefrontCollectionPoint = Pick<
  CollectionPoint,
  "id" | "name" | "description" | "address" | "postcode" | "feeCents" | "weeklyHours" | "sortOrder"
> & {
  readonly lat?: number | null;
  readonly lng?: number | null;
};

export type StorefrontCollectionPointWithDistance = StorefrontCollectionPoint & {
  readonly distanceKm: number | null;
};

export function applyCollectionPointFeeOverride<
  T extends Pick<StorefrontCollectionPoint, "feeCents">,
>(points: readonly T[], settings: CollectionPointFeeOverride | null | undefined): readonly T[] {
  if (settings?.collectionPointFeeOverrideEnabled !== true) return points;
  const feeCents = resolveCollectionPointFee(0, settings);
  return points.map((point) => ({ ...point, feeCents }));
}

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

export type CollectionPointFeeSummary =
  | { readonly kind: "none" }
  | { readonly kind: "free" }
  | { readonly kind: "single"; readonly feeCents: number }
  | { readonly kind: "range"; readonly minCents: number; readonly maxCents: number };

/**
 * Summarises fees across offered collection points:
 * - empty -> `{ kind: "none" }`
 * - all 0 -> `{ kind: "free" }`
 * - all equal (> 0) -> `{ kind: "single", feeCents }`
 * - mixed -> `{ kind: "range", minCents, maxCents }`
 */
export function summarizeCollectionPointFees(
  points: readonly Pick<StorefrontCollectionPoint, "feeCents">[],
): CollectionPointFeeSummary {
  if (points.length === 0) return { kind: "none" };
  let minCents = Number.POSITIVE_INFINITY;
  let maxCents = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    if (point.feeCents < minCents) minCents = point.feeCents;
    if (point.feeCents > maxCents) maxCents = point.feeCents;
  }
  if (maxCents <= 0) return { kind: "free" };
  if (minCents === maxCents) return { kind: "single", feeCents: minCents };
  return { kind: "range", minCents, maxCents };
}

/**
 * Formats a fee summary for the Ordering details overlay and header service tile:
 * - none -> `null`
 * - free -> `freeLabel` ("Free" / "Gratuit")
 * - single -> `formatMoney(feeCents, locale)`
 * - range -> `"€min–€max"`
 */
export function formatCollectionPointFeeSummary(
  summary: CollectionPointFeeSummary,
  locale: SupportedLocale,
  freeLabel: string,
): string | null {
  switch (summary.kind) {
    case "none":
      return null;
    case "free":
      return freeLabel;
    case "single":
      return formatMoney(summary.feeCents, locale);
    case "range":
      return `${formatMoney(summary.minCents, locale)}–${formatMoney(summary.maxCents, locale)}`;
  }
}

/**
 * Formats a fee summary pill for the Checkout "Collection point" method card:
 * - none -> `null`
 * - free -> `freeLabel`
 * - single -> `formatMoney(feeCents, locale)`
 * - range -> `fromTemplate` with `{amount}` replaced by `freeLabel` (when min is 0) or formatted min.
 */
export function formatCollectionPointFromFee(
  summary: CollectionPointFeeSummary,
  locale: SupportedLocale,
  freeLabel: string,
  fromTemplate: string,
): string | null {
  switch (summary.kind) {
    case "none":
      return null;
    case "free":
      return freeLabel;
    case "single":
      return formatMoney(summary.feeCents, locale);
    case "range": {
      const minText = summary.minCents <= 0 ? freeLabel : formatMoney(summary.minCents, locale);
      return fromTemplate.replace("{amount}", minText);
    }
  }
}

export function toStorefrontCollectionPoint(
  location: CollectionPoint,
  coords?: GeoPoint | null,
): StorefrontCollectionPoint {
  return {
    id: location.id,
    name: location.name,
    description: location.description,
    address: location.address,
    postcode: location.postcode,
    feeCents: location.feeCents,
    weeklyHours: location.weeklyHours,
    sortOrder: location.sortOrder,
    lat: coords?.lat ?? null,
    lng: coords?.lng ?? null,
  };
}

const EARTH_RADIUS_KM = 6371;
const DEG_TO_RAD = Math.PI / 180;
const DISTANCE_INTL_LOCALES: Record<SupportedLocale, string> = { en: "en-GB", fr: "fr-FR" };

/** True when both `lat` and `lng` are finite numbers (including 0). */
export function hasValidCoordinates(point: {
  readonly lat?: number | null;
  readonly lng?: number | null;
}): point is GeoPoint {
  return (
    typeof point.lat === "number" &&
    Number.isFinite(point.lat) &&
    typeof point.lng === "number" &&
    Number.isFinite(point.lng)
  );
}

/** Great-circle distance in kilometres between two WGS84 coordinates (haversine formula). */
export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLng = (b.lng - a.lng) * DEG_TO_RAD;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  const clamped = Math.min(1, Math.max(0, h));
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(clamped));
}

/**
 * Returns a new array of collection points annotated with `distanceKm` (null when coordinates
 * are missing). With no valid `origin`, preserves the input order with `distanceKm: null`.
 * With a valid `origin`, geocoded points come first sorted nearest-first (ties broken by
 * `sortOrder`), followed by points without coordinates in `sortOrder` order.
 */
export function sortCollectionPointsByDistance(
  points: readonly StorefrontCollectionPoint[],
  origin: GeoPoint | null | undefined,
): readonly StorefrontCollectionPointWithDistance[] {
  if (!origin || !hasValidCoordinates(origin)) {
    return points.map((point) => ({ ...point, distanceKm: null }));
  }

  return points
    .map((point) => ({
      ...point,
      distanceKm: hasValidCoordinates(point) ? haversineKm(origin, point) : null,
    }))
    .toSorted((a, b) => {
      if (a.distanceKm === null && b.distanceKm === null) {
        return a.sortOrder - b.sortOrder;
      }
      if (a.distanceKm === null) return 1;
      if (b.distanceKm === null) return -1;
      if (a.distanceKm !== b.distanceKm) {
        return a.distanceKm - b.distanceKm;
      }
      return a.sortOrder - b.sortOrder;
    });
}

/** Formats a distance in km as localized metres (< 1 km) or kilometres. */
export function formatDistance(
  distanceKm: number | null | undefined,
  locale: SupportedLocale,
): string | null {
  if (
    distanceKm === null ||
    distanceKm === undefined ||
    !Number.isFinite(distanceKm) ||
    distanceKm < 0
  ) {
    return null;
  }
  const intlLocale = DISTANCE_INTL_LOCALES[locale];
  const meters = Math.round(distanceKm * 1000);
  if (meters < 1000) {
    return new Intl.NumberFormat(intlLocale, {
      style: "unit",
      unit: "meter",
      unitDisplay: "short",
    }).format(meters);
  }
  const km = meters / 1000;
  return new Intl.NumberFormat(intlLocale, {
    style: "unit",
    unit: "kilometer",
    unitDisplay: "short",
    maximumFractionDigits: km >= 10 ? 0 : 1,
  }).format(km);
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
