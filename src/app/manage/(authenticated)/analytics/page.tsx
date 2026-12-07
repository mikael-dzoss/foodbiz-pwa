import type { Metadata } from "next";
import { requireManagerOrOwnerSession } from "@/lib/auth";
import { getManagerLocale } from "@/lib/i18n/manager-locale";
import { getDictionary } from "@/domain/i18n";
import { analyticsQuerySchema } from "@/domain";
import { AnalyticsView } from "@/features/analytics";
import { getAnalyticsData } from "@/features/analytics/analytics-data";

export async function generateMetadata(): Promise<Metadata> {
  const dict = getDictionary(await getManagerLocale()).analytics;
  return { title: dict.title, description: dict.description };
}

interface AnalyticsPageProps {
  searchParams?: Promise<{ period?: string; from?: string; to?: string }>;
}

export default async function AnalyticsPage({ searchParams }: AnalyticsPageProps = {}) {
  await requireManagerOrOwnerSession();
  const params = searchParams ? await searchParams : undefined;
  const query = analyticsQuerySchema.parse({
    preset: params?.period,
    from: params?.from,
    to: params?.to,
  });
  const data = await getAnalyticsData(query);

  return (
    <div className="mx-auto max-w-xl md:max-w-4xl">
      <AnalyticsView data={data} />
    </div>
  );
}
