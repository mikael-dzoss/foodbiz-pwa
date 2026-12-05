import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { getDictionary } from "@/domain/i18n";
import { requireManagerSession } from "@/lib/auth";
import { getManagerLocale } from "@/lib/i18n/manager-locale";
import { listOrders } from "@/features/orders/order-data";
import { OrderList } from "@/features/orders/components/order-list";
import { getRequestNow } from "@/lib/request-time";
import {
  ORDERS_DEFAULT_PERIOD_COOKIE,
  orderPeriodInputSchema,
  orderPeriodPresetSchema,
  parseDefaultOrderPeriod,
  type OrderPeriod,
} from "@/domain";
import { getBusinessToday } from "@/features/settings/settings-data";
import OrdersLoading from "./loading";

export async function generateMetadata(): Promise<Metadata> {
  const dict = getDictionary(await getManagerLocale());
  return {
    title: dict.orders.title,
    description: dict.manager.meta.ordersDescription,
  };
}

interface OrdersPageProps {
  searchParams?: Promise<{
    tab?: string;
    unpaid?: string;
    payment?: string;
    period?: string;
    since?: string;
    from?: string;
    to?: string;
  }>;
}

export default async function OrdersPage({ searchParams }: OrdersPageProps = {}) {
  await requireManagerSession();
  const params = searchParams ? await searchParams : undefined;
  const isUnpaid = params?.unpaid === "true" || params?.payment === "unpaid";
  const validTabs = ["active", "completed", "cancelled"] as const;
  const initialTab =
    params?.tab && (validTabs as readonly string[]).includes(params.tab)
      ? (params.tab as (typeof validTabs)[number])
      : "active";

  const defaultPreset = parseDefaultOrderPeriod(
    (await cookies()).get(ORDERS_DEFAULT_PERIOD_COOKIE)?.value,
  );
  const defaultPeriod: OrderPeriod = { preset: defaultPreset };

  const presetResult = orderPeriodPresetSchema.safeParse(params?.period ?? defaultPreset);
  const preset = presetResult.success ? presetResult.data : defaultPreset;
  const periodResult = orderPeriodInputSchema.safeParse(
    preset === "since"
      ? { preset, sinceDate: params?.since }
      : preset === "between"
        ? { preset, startDate: params?.from, endDate: params?.to }
        : { preset },
  );
  const businessToday = await getBusinessToday();
  const period =
    periodResult.success &&
    (periodResult.data.preset !== "since" || periodResult.data.sinceDate <= businessToday)
      ? periodResult.data
      : defaultPeriod;

  const initialData = await listOrders({ statusTab: "all", ...period });
  const now = (await getRequestNow()).toISOString();

  return (
    <div className="mx-auto max-w-xl">
      {/* OrderList reads useSearchParams (to preserve other query params when the
          period changes), which always requires a Suspense boundary under Cache Components. */}
      <Suspense fallback={<OrdersLoading />}>
        <OrderList
          initialData={initialData}
          initialTab={initialTab}
          initialUnpaidOnly={isUnpaid}
          defaultPeriod={defaultPeriod}
          now={now}
        />
      </Suspense>
    </div>
  );
}
