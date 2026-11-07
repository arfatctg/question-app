import { Skeleton } from "@/components/ui/skeleton";

export default function InstitutionLoading() {
  return (
    <div className="flex flex-col gap-5">
      <Skeleton className="h-12 w-52" />
      <div className="grid gap-4 md:grid-cols-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <Skeleton key={index} className="h-30 rounded-card" />
        ))}
      </div>
      <Skeleton className="h-72 rounded-card" />
    </div>
  );
}
