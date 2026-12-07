import "server-only";

import { z } from "zod";
import { getRepositories } from "@/lib/repositories";
import { requireAuthenticatedAction } from "@/features/auth";
import { getBusinessTimeZone, getBusinessToday } from "@/features/settings/settings-data";
import {
  type NamedOrder,
  type OrderStatus,
  type Guest,
  type Product,
  type ProductCategory,
  isManagerOrOwnerRole,
  serviceTypeSchema,
  uuidSchema,
  UNKNOWN_GUEST_NAME,
  orderPeriodInputSchema,
  resolveOrderDateRange,
  type OrderPeriod,
} from "@/domain";

import { resolveCollectionPointFee } from "@/domain/collection-point";

export interface OrderShopInfo {
  name: string;
  address: string | null;
}

export interface ManualOrderPickupOption {
  id: string;
  name: string;
  address: string;
  postcode: string;
  feeCents: number;
}

export interface ManualOrderFormData {
  products: Product[];
  categories: ProductCategory[];
  today: string;
  collectionPoints: ManualOrderPickupOption[];
  standardDeliveryEnabled: boolean;
}

export interface EnrichedOrder extends NamedOrder {
  guestPhone?: string | null;
  guestEmail?: string | null;
}

export interface ListOrdersResult {
  orders: EnrichedOrder[];
  period: OrderPeriod;
  today: string;
  counts: {
    active: number;
    completed: number;
    cancelled: number;
    total: number;
    unpaid: number;
    pickup: number;
    delivery: number;
  };
}

export const listOrdersFilterSchema = z
  .intersection(
    orderPeriodInputSchema,
    z.object({
      statusTab: z.enum(["active", "completed", "cancelled", "all"]).optional(),
      serviceType: serviceTypeSchema.optional(),
      unpaidOnly: z.boolean().optional(),
      search: z.string().optional(),
    }),
  )
  .optional();

export type ListOrdersFilter = z.input<typeof listOrdersFilterSchema>;

// ponytail: #313 owns full pagination; cap the unpaginated "All" query until then.
export const ORDERS_ALL_CAP = 200;

const ACTIVE_STATUSES: readonly OrderStatus[] = ["NEW", "CONFIRMED", "PREPARING", "READY"];

/**
 * Orders for the manager's business with search, filtering and priority sorting. Read errors
 * throw to the route error boundary.
 */
export async function listOrders(filter?: ListOrdersFilter): Promise<ListOrdersResult> {
  const { businessId } = await requireAuthenticatedAction();
  const parsedFilter = listOrdersFilterSchema.parse(filter);
  const period = orderPeriodInputSchema.parse(parsedFilter ?? {});
  const [today, timeZone] = await Promise.all([getBusinessToday(), getBusinessTimeZone()]);
  const range = resolveOrderDateRange(period, today, timeZone);
  const repos = getRepositories();

  const [ordersForPeriod, allGuests] = await Promise.all([
    range
      ? repos.orders.list(businessId, { fromDate: range.startDate, toDate: range.endDate })
      : repos.orders.list(businessId),
    repos.guests.list(businessId),
  ]);

  const cappedOrders = range
    ? ordersForPeriod
    : ordersForPeriod
        .toSorted(
          (a, b) =>
            b.requestedDate.localeCompare(a.requestedDate) ||
            b.createdAt.localeCompare(a.createdAt),
        )
        .slice(0, ORDERS_ALL_CAP);

  const guestMap = new Map<string, Guest>();
  for (const g of allGuests) {
    guestMap.set(g.id, g);
  }

  // Enrich orders with guest name/phone/email (name is resolved via guestId, never stored)
  const enrichedOrders: EnrichedOrder[] = cappedOrders.map((o) => {
    const g = guestMap.get(o.guestId);
    return {
      ...o,
      guestName: g?.name ?? UNKNOWN_GUEST_NAME,
      guestPhone: g?.phone ?? null,
      guestEmail: g?.email ?? null,
      deliveryAddress: o.deliveryAddress ?? g?.address ?? null,
    };
  });

  // Compute counts from the period-filtered (and, for All, capped) payload.
  const activeCount = enrichedOrders.filter((o) => ACTIVE_STATUSES.includes(o.status)).length;
  const completedCount = enrichedOrders.filter((o) => o.status === "COMPLETED").length;
  const cancelledCount = enrichedOrders.filter((o) => o.status === "CANCELLED").length;
  const unpaidCount = enrichedOrders.filter((o) => o.paid === "unpaid").length;
  const pickupCount = enrichedOrders.filter((o) => o.serviceType === "pickup").length;
  const deliveryCount = enrichedOrders.filter((o) => o.serviceType === "delivery").length;

  let filtered = enrichedOrders;

  // Filter by tab: active (default) | completed | cancelled | all
  const tab = parsedFilter?.statusTab ?? "active";
  if (tab !== "all") {
    if (tab === "active") {
      filtered = filtered.filter((o) => ACTIVE_STATUSES.includes(o.status));
    } else if (tab === "completed") {
      filtered = filtered.filter((o) => o.status === "COMPLETED");
    } else if (tab === "cancelled") {
      filtered = filtered.filter((o) => o.status === "CANCELLED");
    }
  }

  // Filter by unpaid only
  if (parsedFilter?.unpaidOnly) {
    filtered = filtered.filter((o) => o.paid === "unpaid");
  }

  // Filter by service type
  if (parsedFilter?.serviceType) {
    filtered = filtered.filter((o) => o.serviceType === parsedFilter.serviceType);
  }

  // Filter by search query (name, phone, order reference)
  if (parsedFilter?.search && parsedFilter.search.trim().length > 0) {
    const query = parsedFilter.search.trim().toLowerCase();
    const queryDigits = query.replace(/\D/g, "");

    filtered = filtered.filter((o) => {
      // Order reference e.g. #42 or 42
      const numStr = o.orderNumber ? String(o.orderNumber) : "";
      if (numStr === query || `#${numStr}` === query) return true;
      if (numStr.includes(query)) return true;

      // Guest name or submittedName mismatch
      if (o.guestName.toLowerCase().includes(query)) return true;
      if (o.submittedName && o.submittedName.toLowerCase().includes(query)) return true;

      // Guest phone
      if (o.guestPhone && o.guestPhone.toLowerCase().includes(query)) return true;
      if (queryDigits.length >= 3 && o.guestPhone && o.guestPhone.includes(queryDigits)) {
        return true;
      }

      // Tracking token
      if (o.trackingToken && o.trackingToken.toLowerCase().includes(query)) return true;

      return false;
    });
  }

  // Sort: ASAP first, then requested date/time chronologically
  // If an order has no requestedTime, it is treated as ASAP for that date.
  filtered.sort((a, b) => {
    // 1. Prioritize NEW status within active triage
    if (a.status === "NEW" && b.status !== "NEW") return -1;
    if (b.status === "NEW" && a.status !== "NEW") return 1;

    // 2. Sort by requestedDate
    if (a.requestedDate !== b.requestedDate) {
      return a.requestedDate.localeCompare(b.requestedDate);
    }

    // 3. For the same date, ASAP (no requestedTime or null) comes before scheduled times
    if (!a.requestedTime && b.requestedTime) return -1;
    if (a.requestedTime && !b.requestedTime) return 1;
    if (a.requestedTime && b.requestedTime) {
      return a.requestedTime.localeCompare(b.requestedTime);
    }

    // 4. Default to newest creation first
    return b.createdAt.localeCompare(a.createdAt);
  });

  return {
    orders: filtered,
    period,
    today,
    counts: {
      active: activeCount,
      completed: completedCount,
      cancelled: cancelledCount,
      total: enrichedOrders.length,
      unpaid: unpaidCount,
      pickup: pickupCount,
      delivery: deliveryCount,
    },
  };
}

/** A single order with its guest and shop details, or null when the id is malformed or unknown. */
export async function getOrder(
  orderId: string,
): Promise<{ order: EnrichedOrder; guest: Guest | null; shop: OrderShopInfo | null } | null> {
  const { businessId } = await requireAuthenticatedAction();
  const parsedId = uuidSchema.safeParse(orderId);
  if (!parsedId.success) return null;
  const repos = getRepositories();

  const order = await repos.orders.findById(businessId, parsedId.data);
  if (!order) return null;

  const [guest, business] = await Promise.all([
    repos.guests.findById(businessId, order.guestId),
    repos.business.findById(businessId),
  ]);
  return {
    order: {
      ...order,
      guestName: guest?.name ?? UNKNOWN_GUEST_NAME,
      guestPhone: guest?.phone ?? null,
      guestEmail: guest?.email ?? null,
      deliveryAddress: order.deliveryAddress ?? guest?.address ?? null,
    },
    guest,
    shop: business ? { name: business.name, address: business.address ?? null } : null,
  };
}

/** Data for the manual order screen: visible products, categories, business date and active relay locations. */
export async function getManualOrderFormData(): Promise<ManualOrderFormData> {
  const { businessId, session } = await requireAuthenticatedAction();
  const canViewCost = isManagerOrOwnerRole(session.user.role);
  const repos = getRepositories();

  const [products, categories, settings, locations, today] = await Promise.all([
    repos.products.list(businessId, { visibleOnly: true }),
    repos.categories.list(businessId),
    repos.business.getSettings(businessId),
    repos.collectionPoints.listByBusiness(businessId),
    getBusinessToday(),
  ]);

  const collectionPoints: ManualOrderPickupOption[] = locations
    .filter((location) => location.isActive)
    .toSorted((a, b) => a.sortOrder - b.sortOrder)
    .map((location) => ({
      id: location.id,
      name: location.name,
      address: location.address,
      postcode: location.postcode,
      feeCents: resolveCollectionPointFee(location.feeCents, settings),
    }));

  return {
    products: canViewCost ? products : products.map((p) => ({ ...p, unitCost: 0 })),
    categories,
    today,
    collectionPoints,
    standardDeliveryEnabled: settings?.serviceTypes.standardDelivery ?? true,
  };
}
