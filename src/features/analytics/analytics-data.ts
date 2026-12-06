import "server-only";

import { getRepositories } from "@/lib/repositories";
import { requireManagerOrOwnerAction } from "@/features/auth";
import { getBusinessTimeZone } from "@/features/settings/settings-data";
import { getRequestNow } from "@/lib/request-time";
import { type AnalyticsData, type AnalyticsQuery, buildAnalytics } from "@/domain";

/** Analytics for the signed-in manager/owner's business. Read errors throw to the route error boundary. */
export async function getAnalyticsData(query: AnalyticsQuery): Promise<AnalyticsData> {
  const { businessId } = await requireManagerOrOwnerAction();
  const repos = getRepositories();
  const [orders, expenses, timeZone, now] = await Promise.all([
    repos.orders.list(businessId),
    repos.expenses.list(businessId),
    getBusinessTimeZone(),
    getRequestNow(),
  ]);
  return buildAnalytics({ orders, expenses, query, now, timeZone });
}
