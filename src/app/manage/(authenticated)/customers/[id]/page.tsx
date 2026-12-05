import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isOwnerRole } from "@/domain/auth";
import { getDictionary } from "@/domain/i18n";
import { requireManagerSession } from "@/lib/auth";
import { getManagerLocale } from "@/lib/i18n/manager-locale";
import { getCustomer } from "@/features/customers/customer-data";
import { CustomerDetail } from "@/features/customers/components/customer-detail";

export async function generateMetadata(): Promise<Metadata> {
  const dict = getDictionary(await getManagerLocale()).manager.meta;
  return {
    title: dict.customerDetailTitle,
    description: dict.customerDetailDescription,
  };
}

export default async function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, session, locale] = await Promise.all([
    params,
    requireManagerSession(),
    getManagerLocale(),
  ]);
  const detail = await getCustomer(id);
  if (!detail) notFound();
  const dict = getDictionary(locale);
  return (
    <div className="mx-auto max-w-xl">
      <CustomerDetail
        summary={detail.summary}
        orders={detail.orders}
        dict={dict}
        eraseDisabledReason={
          isOwnerRole(session.user.role) ? undefined : dict.common.ownerOnlyNotice
        }
      />
    </div>
  );
}
