import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { getT } from "@/i18n/server";

type LinkListCardProps = {
  title: string;
  href: string;
  items: { label: string; value?: React.ReactNode }[];
  emptyLabel: string;
};

async function LinkListCard({
  title,
  href,
  items,
  emptyLabel,
}: LinkListCardProps) {
  const t = await getT();
  return (
    <Card className="gap-0 p-3">
      <div className="flex items-center justify-between rounded-full bg-surface-alt px-5 py-2.5">
        <h2 className="text-xl font-medium">{title}</h2>
        <Link
          href={href}
          aria-label={t("Open {section}", { section: title })}
          className="flex size-8 items-center justify-center rounded-full transition hover:bg-white/70 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
        >
          <ArrowUpRight className="size-5" />
        </Link>
      </div>
      <div className="px-4 pt-1">
        {items.length === 0 ? (
          <p className="py-8 text-center text-base text-muted-foreground">
            {emptyLabel}
          </p>
        ) : (
          items.map((item) => (
            <div
              key={item.label}
              className="flex items-center justify-between gap-3 border-b border-border/70 py-3 text-lg last:border-0"
            >
              <span>{item.label}</span>
              {item.value ? (
                <span className="text-muted-foreground">{item.value}</span>
              ) : null}
            </div>
          ))
        )}
      </div>
    </Card>
  );
}

export { LinkListCard };
