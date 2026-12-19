import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { getT } from "@/i18n/server";

export type LinkListItem = {
  label: string;
  value?: React.ReactNode;
  badge?: boolean;
  progress?: number;
  dotClassName?: string;
};

export type LinkListSegment = {
  value: number;
  className: string;
};

type LinkListCardProps = {
  title: string;
  href: string;
  items: LinkListItem[];
  emptyLabel: string;
  segments?: LinkListSegment[];
};

async function LinkListCard({
  title,
  href,
  items,
  emptyLabel,
  segments,
}: LinkListCardProps) {
  const t = await getT();
  const totalSegment = segments?.reduce((sum, s) => sum + Math.max(0, s.value), 0) ?? 0;

  return (
    <Card className="gap-0 rounded-xl border border-border/70 bg-white p-0 shadow-2xs">
      <div className="flex items-center justify-between border-b border-border/60 px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <Link
          href={href}
          aria-label={t("Open {section}", { section: title })}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-surface hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
        >
          <ArrowUpRight className="size-4" />
        </Link>
      </div>
      <div className="px-4 py-1.5">
        {segments && totalSegment > 0 ? (
          <div className="mt-2 mb-1.5 flex h-2 w-full overflow-hidden rounded-full bg-surface">
            {segments.map((seg, i) => {
              const pct = (Math.max(0, seg.value) / totalSegment) * 100;
              if (pct <= 0) return null;
              return (
                <div
                  key={i}
                  style={{ width: `${pct}%` }}
                  className={`h-full ${seg.className}`}
                />
              );
            })}
          </div>
        ) : null}

        {items.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {emptyLabel}
          </p>
        ) : (
          items.map((item) => (
            <div
              key={item.label}
              className="flex flex-col gap-1.5 border-b border-border/50 py-2.5 text-sm last:border-0"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2">
                  {item.dotClassName ? (
                    <span
                      className={`size-2 shrink-0 rounded-full ${item.dotClassName}`}
                    />
                  ) : null}
                  <span className="truncate text-foreground/90">
                    {item.label}
                  </span>
                </span>
                {item.value !== undefined ? (
                  item.badge ? (
                    <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-800">
                      {item.value}
                    </span>
                  ) : (
                    <span className="shrink-0 text-xs font-semibold text-muted-foreground tabular-nums">
                      {item.value}
                    </span>
                  )
                ) : null}
              </div>
              {typeof item.progress === "number" ? (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-emerald-100">
                  <div
                    style={{
                      width: `${Math.max(0, Math.min(100, item.progress))}%`,
                    }}
                    className="h-full rounded-full bg-[#2f6f18]"
                  />
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>
    </Card>
  );
}

export { LinkListCard };
