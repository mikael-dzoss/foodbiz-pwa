import { formatMoney } from "@/domain/formatting/money";
import type { StorefrontDictionary, SupportedLocale } from "@/domain/i18n";
import { groupWeeklyHours, type OpeningSchedule, type WeeklyHours } from "@/domain/opening-hours";
import {
  collectionPointScheduleFor,
  type StorefrontCollectionPoint,
} from "@/domain/collection-point";

/** Sentinel persisted in client storage when the customer chose standard delivery (to an address). */
export const STANDARD_DELIVERY_VALUE = "standard" as const;

/** Show the first N options before collapsing behind "Show all". */
export const DELIVERY_COLLAPSED_LIMIT = 3;

export interface DeliveryOptionItem {
  readonly id: string;
  readonly kind: "standard" | "relay";
  readonly name: string;
  readonly description: string | null;
  readonly addressLine: string | null;
  readonly feeCents: number;
  readonly hoursText: string | null;
  readonly relay: StorefrontCollectionPoint | null;
}

export interface ResolvedDeliveryChoice {
  readonly optionCount: number;
  readonly unavailable: boolean;
  readonly isSingleOption: boolean;
  readonly requiresChoice: boolean;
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
  return collectionPoints.some((location) => location.id === choice);
}

/**
 * Resolves the effective storefront pickup selection against the current catalog:
 * - 0 options: pickup is unavailable.
 * - 1 option: preselected automatically (the shop or the sole relay).
 * - 2+ options: keeps a still-valid stored choice, otherwise requires the customer to pick.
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
      selectedChoice: null,
      selectedRelay: null,
      hasPaidOption: false,
    };
  }

  if (optionCount === 1) {
    if (standardDeliveryEnabled) {
      return {
        optionCount: 1,
        unavailable: false,
        isSingleOption: true,
        requiresChoice: false,
        selectedChoice: STANDARD_DELIVERY_VALUE,
        selectedRelay: null,
        hasPaidOption: false,
      };
    }
    const soleRelay = collectionPoints[0];
    return {
      optionCount: 1,
      unavailable: false,
      isSingleOption: true,
      requiresChoice: false,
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
      selectedChoice: STANDARD_DELIVERY_VALUE,
      selectedRelay: null,
      hasPaidOption,
    };
  }

  const matchedRelay =
    storedChoice !== null && storedChoice !== STANDARD_DELIVERY_VALUE
      ? (collectionPoints.find((location) => location.id === storedChoice) ?? null)
      : null;

  if (matchedRelay) {
    return {
      optionCount,
      unavailable: false,
      isSingleOption: false,
      requiresChoice: false,
      selectedChoice: matchedRelay.id,
      selectedRelay: matchedRelay,
      hasPaidOption,
    };
  }

  return {
    optionCount,
    unavailable: false,
    isSingleOption: false,
    requiresChoice: true,
    selectedChoice: null,
    selectedRelay: null,
    hasPaidOption,
  };
}

function capitalizeLabel(label: string, locale: SupportedLocale): string {
  if (!label) return label;
  return label[0].toLocaleUpperCase(locale) + label.slice(1);
}

/** Compact one-line summary of weekly hours (e.g. "Tue–Fri 11:30–14:30 · Sat 10:00–12:00"). */
export function formatCompactWeeklyHours(
  weekly: WeeklyHours,
  locale: SupportedLocale,
  closedLabel: string,
): string {
  const openGroups = groupWeeklyHours(weekly, locale).filter(
    (group) => !group.closed && group.ranges.length > 0,
  );
  if (openGroups.length === 0) return closedLabel;
  return openGroups
    .map((group) => `${capitalizeLabel(group.label, locale)} ${group.ranges.join(", ")}`)
    .join(" · ");
}

/** "Free" / "Gratuit" when 0, or "+€1.50" / "+1,50 €" when positive. */
export function formatCollectionPointFee(
  feeCents: number,
  locale: SupportedLocale,
  freeLabel: string,
): string {
  if (feeCents <= 0) return freeLabel;
  return `+${formatMoney(feeCents, locale)}`;
}

export interface BuildDeliveryOptionItemsInput {
  readonly standardDeliveryEnabled: boolean;
  readonly collectionPoints: readonly StorefrontCollectionPoint[];
  readonly standardDeliveryFeeCents?: number;
  readonly businessSchedule: OpeningSchedule;
  readonly locale: SupportedLocale;
  readonly dict: StorefrontDictionary;
}

/** Builds the display rows for the storefront delivery picker (standard delivery first when enabled). */
export function buildDeliveryOptionItems({
  standardDeliveryEnabled,
  collectionPoints,
  standardDeliveryFeeCents = 0,
  businessSchedule,
  locale,
  dict,
}: BuildDeliveryOptionItemsInput): DeliveryOptionItem[] {
  const items: DeliveryOptionItem[] = [];

  if (standardDeliveryEnabled) {
    items.push({
      id: STANDARD_DELIVERY_VALUE,
      kind: "standard",
      name: dict.deliveryOptionStandard,
      description: dict.deliveryOptionStandardHint,
      addressLine: null,
      feeCents: standardDeliveryFeeCents,
      hoursText: null,
      relay: null,
    });
  }

  for (const location of collectionPoints) {
    let hoursText: string;
    if (location.weeklyHours === null) {
      hoursText = dict.collectionPointSameAsShopHours;
    } else {
      const effectiveWeekly = collectionPointScheduleFor(
        businessSchedule,
        location.weeklyHours,
      ).weekly;
      hoursText = effectiveWeekly
        ? formatCompactWeeklyHours(effectiveWeekly, locale, dict.storeClosedBadge)
        : dict.collectionPointSameAsShopHours;
    }

    items.push({
      id: location.id,
      kind: "relay",
      name: location.name,
      description: location.description?.trim() || null,
      addressLine: `${location.address}, ${location.postcode}`,
      feeCents: location.feeCents,
      hoursText,
      relay: location,
    });
  }

  return items;
}
