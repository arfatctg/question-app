import type { ReactNode } from "react";

type StatCardProps = {
  label: string;
  value: ReactNode;
  hint?: string;
};

function StatCard({ label, value, hint }: StatCardProps) {
  return (
    <div className="flex min-h-30 items-center justify-between gap-4 rounded-card bg-surface p-5 sm:p-7">
      <div className="space-y-1">
        <p className="max-w-44 text-xl leading-snug">{label}</p>
        {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
      </div>
      <span className="text-[2.75rem] leading-none font-semibold tracking-tight tabular-nums">
        {value}
      </span>
    </div>
  );
}

export { StatCard };
