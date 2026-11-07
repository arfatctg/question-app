import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div className="flex min-h-screen gap-4 p-3 sm:p-4 lg:p-5">
      <div className="hidden w-[300px] shrink-0 flex-col gap-4 rounded-panel bg-surface p-6 lg:flex">
        <Skeleton className="h-8 w-40" />
        <div className="mt-6 flex flex-col gap-2">
          {Array.from({ length: 7 }).map((_, index) => (
            <Skeleton key={index} className="h-12 w-full rounded-full" />
          ))}
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-5">
        <Skeleton className="h-14 w-full rounded-full" />
        <Skeleton className="h-12 w-52" />
        <div className="grid gap-4 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton key={index} className="h-30 rounded-card" />
          ))}
        </div>
        <Skeleton className="h-72 rounded-card" />
      </div>
    </div>
  );
}
