import { redirect } from "next/navigation";
import { requireManagerOrOwnerSession } from "@/lib/auth";

// Redirect-only route: there is no UI to show instantly.
export const instant = false;

export default async function NewExpensePage() {
  await requireManagerOrOwnerSession();
  redirect("/manage/expenses?action=new");
}
