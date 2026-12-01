"use server";

import { z } from "zod";
import { defineAction } from "@/lib/actions/define-action";
import { getManagerSession } from "@/lib/auth";

const managerStorefrontEntryInputSchema = z.object({
  source: z.literal("manager-more"),
});

/** Returns a manager-only return path without redirecting unauthenticated storefront visitors. */
export const getManagerStorefrontEntryAction = defineAction(
  "getManagerStorefrontEntry",
  { auth: "public", input: managerStorefrontEntryInputSchema },
  async () => {
    const session = await getManagerSession();
    return session
      ? { show: true, redirectTarget: "/manage/more" }
      : { show: false, redirectTarget: null };
  },
);
