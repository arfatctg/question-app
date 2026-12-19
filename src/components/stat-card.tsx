import type { ReactNode } from "react";

type StatCardProps = {
  label: string;
  value: ReactNode;
  hint?: string;
  icon?: ReactNode;
};

function StatCard({ label, value, hint, icon }: StatCardProps) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-border/70 bg-white px-4 py-3.5 shadow-2xs">
      <div className="flex min-w-0 items-center gap-3">
        {icon ? (
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 [&_svg]:size-4">
            {icon}
          </div>
        ) : null}
        <div className="min-w-0 space-y-0.5">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
        </div>
      </div>
      <span className="text-2xl leading-none font-bold tracking-tight tabular-nums sm:text-[1.75rem]">
        {value}
      </span>
    </div>
  );
}

export { StatCard };
