"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { readInstitutionScanPage } from "@/lib/tenant-question-actions";

/**
 * Uploaded pages that were never read (a batch stopped early, or a page came
 * back empty) can be picked up here without rescanning the whole paper.
 */
export function ResumeScanPages({
  jobId,
  pages,
}: {
  jobId: string;
  pages: { index: number; label: string; failed: boolean }[];
}) {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [current, setCurrent] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);

  async function readRemaining() {
    setBusy(true);
    setError(null);

    for (let position = 0; position < pages.length; position += 1) {
      setCurrent(position + 1);
      const page = pages[position];
      const result = await readInstitutionScanPage(jobId, page.index);
      if (!result.ok) {
        setError(result.error);
        break;
      }
    }

    setBusy(false);
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-dashed border-brand/40 bg-brand-50/30 p-4">
      <div className="flex flex-col gap-0.5">
        <p className="text-sm font-medium">
          {t.plural(pages.length, {
            one: "{count} page is uploaded but not read yet.",
            other: "{count} pages are uploaded but not read yet.",
          })}
        </p>
        <p className="text-xs text-muted-foreground">
          {busy
            ? t("Reading page {current} of {total}…", {
                current,
                total: pages.length,
              })
            : pages
                .map((page) =>
                  t("Page {number} — {name}", {
                    number: page.index + 1,
                    name: page.label,
                  }),
                )
                .join(" · ")}
        </p>
        {error ? (
          <p className="text-xs text-destructive">{t.text(error)}</p>
        ) : null}
      </div>
      <Button
        type="button"
        variant="brand"
        size="sm"
        disabled={busy}
        onClick={readRemaining}
      >
        {busy ? <Loader2 className="animate-spin" /> : <ScanLine />}
        {busy
          ? t("Reading…")
          : t.plural(pages.length, {
              one: "Read {count} remaining page",
              other: "Read {count} remaining pages",
            })}
      </Button>
    </div>
  );
}
