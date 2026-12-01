import { Skeleton } from "@/components/ui/skeleton";

export default function ProductsLoading() {
  return (
    <div
      className="mx-auto max-w-xl space-y-4 md:max-w-4xl lg:max-w-5xl"
      aria-busy="true"
      data-testid="products-loading"
    >
      <Skeleton className="h-10 w-40" />
      <Skeleton className="h-11 w-full rounded-lg" />
      <div className="border-border bg-card divide-border divide-y overflow-hidden rounded-xl border">
        {Array.from({ length: 6 }, (_, index) => (
          <div
            key={index}
            className="flex items-center justify-between gap-4 p-3.5"
            aria-hidden="true"
          >
            <div className="space-y-2">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-3 w-48" />
            </div>
            <Skeleton className="h-5 w-14" />
          </div>
        ))}
      </div>
    </div>
  );
}
