"use server";

import { revalidatePath } from "next/cache";
import { getRepositories } from "@/lib/repositories";
import { defineAction } from "@/lib/actions/define-action";
import { ActionError } from "@/lib/actions/types";
import { eraseCustomerInputSchema, updateCustomerInputSchema } from "@/domain/customers";
import { GuestRepoError } from "@/domain/guest";

export const updateCustomerAction = defineAction(
  "updateCustomer",
  { auth: "member", input: updateCustomerInputSchema },
  async ({ input: { id, name, notes }, businessId }) => {
    const repos = getRepositories();
    const existing = await repos.guests.findById(businessId, id);
    if (!existing) throw new ActionError("NOT_FOUND");
    if (existing.erasedAt) {
      throw new ActionError(
        "CONFLICT",
        "Contact details of an erased customer cannot be modified.",
        { reason: "GUEST_ERASED" },
      );
    }
    try {
      const updated = await repos.guests.update(businessId, id, { name, notes: notes || null });
      revalidatePath("/manage", "layout");
      return updated;
    } catch (err) {
      if (err instanceof GuestRepoError && err.code === "GUEST_ERASED") {
        throw new ActionError("CONFLICT", err.message, { reason: err.code });
      }
      throw err;
    }
  },
);

export const eraseCustomerContactDetailsAction = defineAction(
  "eraseCustomerContactDetails",
  { auth: "owner", input: eraseCustomerInputSchema },
  async ({ input: { id }, businessId }) => {
    try {
      const erasedAt = await getRepositories().guests.eraseContactDetails(businessId, id);
      revalidatePath("/manage/customers");
      revalidatePath(`/manage/customers/${id}`);
      revalidatePath("/manage", "layout");
      return { erasedAt };
    } catch (err) {
      if (err instanceof GuestRepoError) {
        if (err.code === "GUEST_NOT_FOUND") {
          throw new ActionError("NOT_FOUND", err.message, { reason: err.code });
        }
        if (err.code === "GUEST_HAS_ACTIVE_ORDERS") {
          throw new ActionError("CONFLICT", err.message, { reason: err.code });
        }
        throw new ActionError("INTERNAL");
      }
      throw err;
    }
  },
);
