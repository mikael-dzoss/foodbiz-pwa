import "server-only";

import { getRepositories } from "@/lib/repositories";
import { requireAuthenticatedAction } from "@/features/auth";
import { getBusinessTimeZone } from "@/features/settings/settings-data";
import { getRequestNow } from "@/lib/request-time";
import {
  type DashboardData,
  type DashboardPeriodPreset,
  attachGuestNames,
  buildDashboardData,
  isManagerOrOwnerRole,
} from "@/domain";

const ZERO_DELTA = { absolute: 0, percentage: 0 } as const;

function stripFinancialKpis(data: DashboardData): DashboardData {
  const zeroSummary = (summary: DashboardData["kpis"]["current"]) => ({
    ...summary,
    revenue: 0,
    pendingRevenue: 0,
    totalPendingRevenue: 0,
    costs: 0,
    profit: 0,
    averageOrderValue: 0,
  });

  return {
    ...data,
    kpis: {
      ...data.kpis,
      current: zeroSummary(data.kpis.current),
      previous: data.kpis.previous ? zeroSummary(data.kpis.previous) : null,
      deltas: data.kpis.deltas
        ? {
            ...data.kpis.deltas,
            revenue: ZERO_DELTA,
            pendingRevenue: ZERO_DELTA,
            costs: ZERO_DELTA,
            profit: ZERO_DELTA,
            averageOrderValue: ZERO_DELTA,
          }
        : null,
    },
  };
}

/**
 * Aggregated dashboard metrics, operational triage items and activity feed for the signed-in
 * member's business. Staff skip the expenses fetch (RLS denies it and profit must never silently
 * equal revenue) and receive zeroed financial KPIs. Read errors throw to the route error boundary.
 */
export async function getDashboardData(
  periodPreset: DashboardPeriodPreset = "today",
  now?: Date,
): Promise<DashboardData> {
  const { businessId, session } = await requireAuthenticatedAction();
  const canViewFinances = isManagerOrOwnerRole(session.user.role);
  const repos = getRepositories();
  const [orders, guests, expenses, products, timeZone, requestNow] = await Promise.all([
    repos.orders.list(businessId),
    repos.guests.list(businessId),
    canViewFinances ? repos.expenses.list(businessId) : Promise.resolve([]),
    repos.products.list(businessId),
    getBusinessTimeZone(),
    now ?? getRequestNow(),
  ]);

  const dashboard = buildDashboardData({
    orders: attachGuestNames(orders, guests),
    expenses,
    products: canViewFinances ? products : products.map((p) => ({ ...p, unitCost: 0 })),
    periodPreset,
    now: requestNow,
    timeZone,
  });

  return canViewFinances ? dashboard : stripFinancialKpis(dashboard);
}
