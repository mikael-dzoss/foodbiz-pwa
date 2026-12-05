import type { Metadata } from "next";
import { getDictionary } from "@/domain/i18n";
import { getManagerLocale } from "@/lib/i18n/manager-locale";
import { listCustomers } from "@/features/customers/customer-data";
import { CustomerList } from "@/features/customers/components/customer-list";
import { getBusinessToday } from "@/features/settings/settings-data";

export async function generateMetadata(): Promise<Metadata> {
  const dict = getDictionary(await getManagerLocale()).customers;
  return {
    title: dict.title,
    description: dict.subtitle,
  };
}

export default async function CustomersPage() {
  const [customers, businessToday, locale] = await Promise.all([
    listCustomers(),
    getBusinessToday(),
    getManagerLocale(),
  ]);
  return (
    <div className="mx-auto max-w-xl">
      <CustomerList
        customers={customers}
        businessToday={businessToday}
        dict={getDictionary(locale).customers}
        locale={locale}
      />
    </div>
  );
}
