import "server-only";

import { cache } from "react";
import { requireAuthenticatedAction } from "@/features/auth";
import { getRepositories } from "@/lib/repositories";
import { DEFAULT_TIMEZONE, getZonedDay, type Business, type BusinessSettings } from "@/domain";
import { getRequestNow } from "@/lib/request-time";

/** The signed-in manager's business profile. Read errors throw to the route error boundary. */
export async function getBusinessProfile(): Promise<Business> {
  const { businessId } = await requireAuthenticatedAction();
  const business = await getRepositories().business.findById(businessId);
  if (!business) throw new Error("Business not found");
  return business;
}

/** Settings used until the business saves its first settings row. */
function defaultSettings(businessId: string): BusinessSettings {
  return {
    businessId,
    currency: "EUR",
    dateFormat: "DD/MM/YYYY",
    lowStockThreshold: 5,
    taxPercentage: 0,
    notifications: true,
    acceptingOrders: true,
    serviceTypes: { pickup: true, standardDelivery: true, collectionPoint: false, dineIn: true },
    openingHours: "",
    weeklyHours: null,
    hoursExceptions: [],
    orderTimingAsap: true,
    orderTimingScheduled: true,
    orderTimingTimeOptional: true,
    deliveryFee: 0,
    collectionPointFeeOverrideEnabled: false,
    collectionPointFeeOverrideCents: 0,
    minOrderAmount: 0,
    deliveryPostcodeAllowlist: [],
    leadTimeValue: 1,
    leadTimeUnit: "business_days",
    revolutRevtag: "",
    weroIdentifier: "",
    paymentMethods: { cash: true, card: false, revolut: true, wero: true },
    paymentInstructionsEn: "",
    paymentInstructionsFr: "",
    inAppAlerts: true,
    soundAlerts: true,
    timezone: DEFAULT_TIMEZONE,
  };
}

/** Business settings, or the defaults when none are stored yet. Read errors throw. */
export async function getBusinessSettings(): Promise<BusinessSettings> {
  const { businessId } = await requireAuthenticatedAction();
  return (await getRepositories().business.getSettings(businessId)) ?? defaultSettings(businessId);
}

/** The signed-in manager's business time zone (IANA name), deduplicated per request. */
export const getBusinessTimeZone = cache(async (): Promise<string> => {
  return (await getBusinessSettings()).timezone;
});

/** Today's calendar day (YYYY-MM-DD) on the business calendar, read at request time. */
export async function getBusinessToday(): Promise<string> {
  const [now, timeZone] = await Promise.all([getRequestNow(), getBusinessTimeZone()]);
  return getZonedDay(now, timeZone);
}

/** Everything the ordering settings page needs: settings, shop address, active relay count. */
export async function getOrderingSettingsPageData() {
  const { businessId } = await requireAuthenticatedAction();
  const repos = getRepositories();
  const [business, storedSettings, activeCollectionPoints] = await Promise.all([
    repos.business.findById(businessId),
    repos.business.getSettings(businessId),
    repos.collectionPoints.listByBusiness(businessId, { activeOnly: true }),
  ]);
  return {
    settings: storedSettings ?? defaultSettings(businessId),
    shopAddress: business?.address?.trim() || null,
    activeCollectionPointCount: activeCollectionPoints.length,
  };
}

/** Everything the collection points page shows: the points and whether the service is on. */
export async function getCollectionPointsPageData() {
  const { businessId } = await requireAuthenticatedAction();
  const repos = getRepositories();
  const [settings, locations] = await Promise.all([
    repos.business.getSettings(businessId),
    repos.collectionPoints.listByBusiness(businessId),
  ]);
  return {
    collectionPointServiceEnabled: settings?.serviceTypes.collectionPoint ?? false,
    collectionPointFeeOverrideEnabled: settings?.collectionPointFeeOverrideEnabled ?? false,
    collectionPointFeeOverrideCents: settings?.collectionPointFeeOverrideCents ?? 0,
    locations,
  };
}

/** One of the signed-in business's collection points, or `null` when it does not exist. */
export async function getCollectionPoint(id: string) {
  const { businessId } = await requireAuthenticatedAction();
  const locations = await getRepositories().collectionPoints.listByBusiness(businessId);
  return locations.find((location) => location.id === id) ?? null;
}
