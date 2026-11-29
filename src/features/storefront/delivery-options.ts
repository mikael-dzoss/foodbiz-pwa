import { formatMoney } from "@/domain/formatting/money";
import type { SupportedLocale } from "@/domain/i18n";
import type { StorefrontCollectionPoint } from "@/domain/collection-point";

/** Sentinel persisted in client storage when the customer chose standard delivery (to an address). */
export const STANDARD_DELIVERY_VALUE = "standard" as const;

/** Sentinel persisted when the customer chose the collection-point method but has not picked a point yet. */
export const COLLECTION_POINT_METHOD_VALUE = "collection_point" as const;

/** Show the first N collection points before collapsing behind "Show all". */
export const DELIVERY_COLLAPSED_LIMIT = 3;

export interface ResolvedDeliveryChoice {
  readonly optionCount: number;
  readonly unavailable: boolean;
  readonly isSingleOption: boolean;
  readonly requiresChoice: boolean;
  readonly selectedMethod: "standard" | "collection_point" | null;
  readonly selectedChoice: string | null;
  readonly selectedRelay: StorefrontCollectionPoint | null;
  readonly hasPaidOption: boolean;
}

/** True when `choice` is unset (`null`) or still offered by the current catalog. */
export function isDeliveryChoiceValid(
  choice: string | null,
  standardDeliveryEnabled: boolean,
  collectionPoints: readonly StorefrontCollectionPoint[],
): boolean {
  if (choice === null) return true;
  if (choice === STANDARD_DELIVERY_VALUE) return standardDeliveryEnabled;
  if (choice === COLLECTION_POINT_METHOD_VALUE) return collectionPoints.length > 0;
  return collectionPoints.some((location) => location.id === choice);
}

/**
 * Resolves the effective storefront delivery method & collection point against the current catalog:
 * - 0 options: delivery is unavailable.
 * - Only standard delivery offered: standard is preselected.
 * - Only 1 collection point offered (no standard): method = collection_point and that point is preselected.
 * - Only collection points offered (2+, no standard): method = collection_point is preselected; keeps valid point or requires picking a point.
 * - Both standard and collection points offered: keeps valid stored choice; `"collection_point"` with 1 point auto-selects that point.
 */
export function resolveDeliveryChoice(
  storedChoice: string | null,
  standardDeliveryEnabled: boolean,
  collectionPoints: readonly StorefrontCollectionPoint[],
): ResolvedDeliveryChoice {
  const optionCount = (standardDeliveryEnabled ? 1 : 0) + collectionPoints.length;
  const hasPaidOption = collectionPoints.some((location) => location.feeCents > 0);

  if (optionCount === 0) {
    return {
      optionCount: 0,
      unavailable: true,
      isSingleOption: false,
      requiresChoice: false,
      selectedMethod: null,
      selectedChoice: null,
      selectedRelay: null,
      hasPaidOption: false,
    };
  }

  if (standardDeliveryEnabled && collectionPoints.length === 0) {
    return {
      optionCount: 1,
      unavailable: false,
      isSingleOption: true,
      requiresChoice: false,
      selectedMethod: "standard",
      selectedChoice: STANDARD_DELIVERY_VALUE,
      selectedRelay: null,
      hasPaidOption: false,
    };
  }

  if (!standardDeliveryEnabled && collectionPoints.length === 1) {
    const soleRelay = collectionPoints[0];
    return {
      optionCount: 1,
      unavailable: false,
      isSingleOption: true,
      requiresChoice: false,
      selectedMethod: "collection_point",
      selectedChoice: soleRelay.id,
      selectedRelay: soleRelay,
      hasPaidOption,
    };
  }

  if (storedChoice === STANDARD_DELIVERY_VALUE && standardDeliveryEnabled) {
    return {
      optionCount,
      unavailable: false,
      isSingleOption: false,
      requiresChoice: false,
      selectedMethod: "standard",
      selectedChoice: STANDARD_DELIVERY_VALUE,
      selectedRelay: null,
      hasPaidOption,
    };
  }

  const matchedRelay =
    storedChoice !== null &&
    storedChoice !== STANDARD_DELIVERY_VALUE &&
    storedChoice !== COLLECTION_POINT_METHOD_VALUE
      ? (collectionPoints.find((location) => location.id === storedChoice) ?? null)
      : null;

  if (matchedRelay) {
    return {
      optionCount,
      unavailable: false,
      isSingleOption: false,
      requiresChoice: false,
      selectedMethod: "collection_point",
      selectedChoice: matchedRelay.id,
      selectedRelay: matchedRelay,
      hasPaidOption,
    };
  }

  if (!standardDeliveryEnabled || storedChoice === COLLECTION_POINT_METHOD_VALUE) {
    if (collectionPoints.length === 1) {
      const soleRelay = collectionPoints[0];
      return {
        optionCount,
        unavailable: false,
        isSingleOption: false,
        requiresChoice: false,
        selectedMethod: "collection_point",
        selectedChoice: soleRelay.id,
        selectedRelay: soleRelay,
        hasPaidOption,
      };
    }
    return {
      optionCount,
      unavailable: false,
      isSingleOption: false,
      requiresChoice: true,
      selectedMethod: "collection_point",
      selectedChoice: null,
      selectedRelay: null,
      hasPaidOption,
    };
  }

  return {
    optionCount,
    unavailable: false,
    isSingleOption: false,
    requiresChoice: true,
    selectedMethod: null,
    selectedChoice: null,
    selectedRelay: null,
    hasPaidOption,
  };
}

/** "Free" / "Gratuit" when 0, or formatted currency amount (e.g. "€1.50" / "1,50 €") when positive. */
export function formatCollectionPointFee(
  feeCents: number,
  locale: SupportedLocale,
  freeLabel: string,
): string {
  if (feeCents <= 0) return freeLabel;
  return formatMoney(feeCents, locale);
}
