import { redirect } from "next/navigation";
import { requireManagerOrOwnerSession } from "@/lib/auth";

// Redirect-only route: there is no UI to show instantly.
export const instant = false;

export default async function NewProductPage() {
  await requireManagerOrOwnerSession();
  redirect("/manage/products?action=new");
}
