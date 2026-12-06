import "server-only";

import { requireManagerOrOwnerAction } from "@/features/auth";
import { getRepositories } from "@/lib/repositories";
import type { ExpenseFilter } from "@/domain/repositories";

/** Expenses of the signed-in manager/owner's business. Read errors throw to the route error boundary. */
export async function listExpenses(filter?: ExpenseFilter) {
  const { businessId } = await requireManagerOrOwnerAction();
  return getRepositories().expenses.list(businessId, filter);
}
