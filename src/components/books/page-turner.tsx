"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";

type Props = {
  prevHref: string | null;
  nextHref: string | null;
  current: number;
  total: number;
  action: string;
};

export function PageTurner({ prevHref, nextHref, current, total, action }: Props) {
  const router = useRouter();
  const t = useT();

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) {
        return;
      }
      if (event.key === "ArrowLeft" && prevHref) {
        event.preventDefault();
        router.push(prevHref);
      } else if (event.key === "ArrowRight" && nextHref) {
        event.preventDefault();
        router.push(nextHref);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [prevHref, nextHref, router]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 rounded-3xl border border-border bg-white px-4 py-3">
      {prevHref ? (
        <Button asChild variant="outline" size="sm">
          <Link href={prevHref} rel="prev">
            <ArrowLeft /> {t("Previous page")}
          </Link>
        </Button>
      ) : (
        <Button variant="outline" size="sm" disabled>
          <ArrowLeft /> {t("Previous page")}
        </Button>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-muted-foreground" aria-live="polite">
          {t("Page {current} of {total}", { current, total })}
        </span>
        <form method="get" action={action} className="flex items-center gap-2">
          <label htmlFor="goto-page" className="sr-only">
            {t("Go to page")}
          </label>
          <Input
            id="goto-page"
            name="page"
            type="number"
            min={1}
            max={total}
            defaultValue={current}
            className="h-9 w-20 rounded-full px-3 text-center"
          />
          <Button type="submit" size="sm" variant="secondary">
            {t("Go")}
          </Button>
        </form>
      </div>

      {nextHref ? (
        <Button asChild variant="outline" size="sm">
          <Link href={nextHref} rel="next">
            {t("Next page")} <ArrowRight />
          </Link>
        </Button>
      ) : (
        <Button variant="outline" size="sm" disabled>
          {t("Next page")} <ArrowRight />
        </Button>
      )}
    </div>
  );
}
