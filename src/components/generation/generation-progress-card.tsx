"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { useT } from "@/i18n/client";
import type { GenerationProgress } from "@/app/api/ai-jobs/[jobId]/progress/route";

export function GenerationProgressCard({
  jobId,
  initialStatus,
  initialProgress,
}: {
  jobId: string;
  initialStatus: "QUEUED" | "PROCESSING" | "SUCCEEDED" | "FAILED";
  initialProgress?: GenerationProgress | null;
}) {
  const t = useT();
  const router = useRouter();
  const [status, setStatus] = React.useState(initialStatus);
  const [progress, setProgress] = React.useState<GenerationProgress | null>(
    initialProgress ?? null,
  );

  React.useEffect(() => {
    if (status !== "QUEUED" && status !== "PROCESSING") return;
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await fetch(`/api/ai-jobs/${jobId}/progress`, {
          cache: "no-store",
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          status: "QUEUED" | "PROCESSING" | "SUCCEEDED" | "FAILED";
          progress: GenerationProgress | null;
        };
        if (cancelled) return;
        setStatus(data.status);
        if (data.progress) setProgress(data.progress);
        if (data.status === "SUCCEEDED" || data.status === "FAILED") {
          router.refresh();
        }
      } catch {
        // Ignore transient network errors while polling
      }
    };

    const timer = window.setInterval(poll, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [jobId, status, router]);

  if (status !== "QUEUED" && status !== "PROCESSING") return null;

  const totalSteps = Math.max(1, progress?.total ?? 1);
  const doneSteps = Math.min(totalSteps, progress?.done ?? 0);
  const pct = Math.min(100, Math.round((doneSteps / totalSteps) * 100));
  const produced = progress?.produced ?? 0;
  const target = progress?.target ?? 0;

  return (
    <Card className="gap-3 rounded-xl border border-border/70 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Loader2 className="size-4 animate-spin text-brand" />
          <span>{t("Generating questions…")}</span>
        </div>
        <span className="text-xs font-semibold text-muted-foreground tabular-nums">
          {pct}% · {doneSteps}/{totalSteps}
          {target > 0 ? ` (${produced}/${target})` : ""}
        </span>
      </div>

      <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface">
        <div
          style={{ width: `${Math.max(4, pct)}%` }}
          className="h-full rounded-full bg-brand transition-all duration-300"
        />
      </div>

      {progress?.label ? (
        <p className="text-xs text-muted-foreground">{progress.label}</p>
      ) : null}
    </Card>
  );
}
