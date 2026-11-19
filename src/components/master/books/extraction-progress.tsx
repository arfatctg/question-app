"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CirclePause, LoaderCircle, RotateCcw, TriangleAlert } from "lucide-react";
import { ActionForm } from "@/components/master/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n/translate";
import { resumeBookJob } from "@/lib/book-actions";

export type JobStatus =
  | "QUEUED"
  | "EXTRACTING"
  | "REVIEW"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export type ProgressState = {
  ok: boolean;
  jobId: string;
  status: JobStatus;
  phase: "outline" | "content" | "done";
  chunksDone: number;
  chunksTotal: number;
  tokensUsed: number;
  error: string | null;
  warnings: string[];
};

const TERMINAL: JobStatus[] = ["REVIEW", "COMPLETED", "FAILED", "CANCELLED"];

const LABELS: Record<JobStatus, MessageKey> = {
  QUEUED: "Queued",
  EXTRACTING: "Extracting",
  REVIEW: "Finished with warnings",
  COMPLETED: "Completed",
  FAILED: "Stopped",
  CANCELLED: "Cancelled",
};

type ExtractionProgressProps = {
  jobId: string;
  initial: ProgressState;
};

export function ExtractionProgress({ jobId, initial }: ExtractionProgressProps) {
  const t = useT();
  const router = useRouter();
  const [state, setState] = useState(initial);
  const [running, setRunning] = useState(!TERMINAL.includes(initial.status));

  useEffect(() => {
    setState((current) =>
      current.status === initial.status &&
      current.chunksDone === initial.chunksDone &&
      current.chunksTotal === initial.chunksTotal &&
      current.error === initial.error
        ? current
        : initial,
    );
  }, [initial]);

  useEffect(() => {
    setRunning(!TERMINAL.includes(initial.status));
  }, [initial.jobId, initial.status]);

  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function tick() {
      try {
        const response = await fetch(`/api/master/books/jobs/${jobId}/step`, {
          method: "POST",
          headers: { Accept: "application/json" },
        });
        const data = (await response.json().catch(() => null)) as ProgressState | null;
        if (cancelled) return;

        if (data && typeof data.status === "string") {
          setState(data);
          if (TERMINAL.includes(data.status)) {
            setRunning(false);
            router.refresh();
            return;
          }
        }
        timer = setTimeout(tick, 700);
      } catch {
        if (cancelled) return;
        timer = setTimeout(tick, 4000);
      }
    }

    timer = setTimeout(tick, 400);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [running, jobId, router]);

  const percent =
    state.chunksTotal > 0
      ? Math.min(100, Math.round((state.chunksDone / state.chunksTotal) * 100))
      : 0;
  const canResume = state.status === "FAILED" || state.status === "REVIEW";

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Badge
            variant={
              state.status === "COMPLETED"
                ? "success"
                : state.status === "FAILED"
                  ? "danger"
                  : state.status === "REVIEW"
                    ? "warning"
                    : "brand"
            }
          >
            {running ? <LoaderCircle className="size-3 animate-spin" /> : null}
            {t(LABELS[state.status])}
          </Badge>
          <span className="text-sm text-muted-foreground">
            {state.phase === "outline"
              ? t("Reading the contents page")
              : state.phase === "content"
                ? t("Extracting pages")
                : t("Extraction finished")}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {running ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setRunning(false)}
            >
              <CirclePause />
              {t("Stop")}
            </Button>
          ) : null}
          {canResume ? (
            <ActionForm action={resumeBookJob} values={{ jobId }} variant="outline">
              <RotateCcw />
              {state.status === "REVIEW" ? t("Retry failed pages") : t("Resume")}
            </ActionForm>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="h-2 overflow-hidden rounded-full bg-surface-alt">
          <div
            className="h-full bg-brand transition-[width] duration-500"
            style={{ width: `${percent}%` }}
          />
        </div>
        <div className="flex flex-wrap justify-between gap-2 text-sm text-muted-foreground">
          <span>
            {t("{done} of {total} page ranges done", {
              done: state.chunksDone,
              total: state.chunksTotal,
            })}
            {state.chunksTotal > 0 ? ` · ${percent}%` : ""}
          </span>
          <span>
            {t("{count} tokens used", {
              count: state.tokensUsed.toLocaleString(),
            })}
          </span>
        </div>
      </div>

      {state.error ? (
        <p className="flex items-start gap-2 rounded-2xl bg-[#f7e7e7] px-4 py-3 text-sm text-[#650707]">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <span>{t.text(state.error)}</span>
        </p>
      ) : null}

      {state.warnings.length > 0 ? (
        <div className="rounded-2xl bg-[#fbf0dc] px-4 py-3 text-sm text-[#7a4a00]">
          <p className="font-medium">{t("Warnings")}</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {state.warnings.slice(0, 8).map((warning, index) => (
              <li key={`${index}-${warning.slice(0, 24)}`}>{t.text(warning)}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}
