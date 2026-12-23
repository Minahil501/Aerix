import { Skeleton } from "@/components/ui/skeleton";

export function CardsSkeleton({ count = 6, height = "h-72" }: { count?: number; height?: string }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className={`${height} rounded-xl`} />
      ))}
    </div>
  );
}

export function BlockSkeleton({ height = "h-64" }: { height?: string }) {
  return <Skeleton className={`${height} w-full rounded-xl`} aria-busy="true" aria-label="Loading" />;
}
