"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  CirclePause,
  Download,
  LoaderCircle,
  RotateCcw,
  Trash2,
  TriangleAlert,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useT } from "@/i18n/client";
import type { JobSnapshot } from "@/lib/backup/exporter";
import { cancelJob, deleteJob, resumeJob } from "@/lib/backup-actions";

const TERMINAL = ["SUCCEEDED", "FAILED", "CANCELLED"];

const PHASES: Record<string, string> = {
  queued: "Waiting to start",
  rows: "Reading your data",
  prepare: "Checking the file",
  delete: "Removing existing data",
  media: "Copying images and files",
  write: "Writing rows",
  finish: "Finishing up",
  done: "Finished",
};

function formatBytes(bytes: number | null) {
  if (!bytes || bytes <= 0) return null;
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value < 10 && unit > 0 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

type JobProgressProps = {
  initial: JobSnapshot;
  categories: { key: string; label: string }[];
  backHref: string;
};

export function JobProgress({ initial, categories, backHref }: JobProgressProps) {
  const t = useT();
  const router = useRouter();
  const [state, setState] = useState<JobSnapshot>(initial);

  // An upload that was never started is not safe to step — the step route refuses it.
  const unstarted =
    initial.kind === "RESTORE" &&
    initial.status === "QUEUED" &&
    initial.totalSteps === 0;
  const [running, setRunning] = useState(
    !TERMINAL.includes(initial.status) && !unstarted,
  );

  useEffect(() => {
    setState((current) =>
      current.status === initial.status &&
      current.doneSteps === initial.doneSteps &&
      current.totalSteps === initial.totalSteps &&
      current.error === initial.error &&
      current.phase === initial.phase
        ? current
        : initial,
    );
  }, [initial]);

  useEffect(() => {
    setRunning(!TERMINAL.includes(initial.status) && !unstarted);
  }, [initial.id, initial.status, unstarted]);

  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function tick() {
      try {
        const response = await fetch(`/api/backup/jobs/${state.id}/step`, {
          method: "POST",
          headers: { Accept: "application/json" },
        });
        const data = (await response.json().catch(() => null)) as JobSnapshot | null;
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
  }, [running, state.id, router]);

  const percent =
    state.totalSteps > 0
      ? Math.min(100, Math.round((state.doneSteps / state.totalSteps) * 100))
      : 0;
  const canResume = state.status === "FAILED" || state.status === "CANCELLED";
  const canCancel = state.status === "QUEUED" || state.status === "RUNNING";
  const size = formatBytes(state.fileSize);

  const counted = categories
    .map((category) => ({ ...category, count: state.counts[category.key] }))
    .filter((category): category is { key: string; label: string; count: number } =>
      typeof category.count === "number" && category.count > 0,
    );

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Badge
            variant={
              state.status === "SUCCEEDED"
                ? "success"
                : state.status === "FAILED"
                  ? "danger"
                  : state.status === "CANCELLED"
                    ? "muted"
                    : "brand"
            }
          >
            {running ? <LoaderCircle className="size-3 animate-spin" /> : null}
            {state.status === "SUCCEEDED"
              ? t("Completed")
              : state.status === "FAILED"
                ? t("Stopped")
                : state.status === "CANCELLED"
                  ? t("Cancelled")
                  : state.status === "RUNNING"
                    ? t("Running")
                    : t("Queued")}
          </Badge>
          <span className="text-sm text-muted-foreground">
            {t.text(PHASES[state.phase] ?? state.phase)}
            {state.kind === "BACKUP" ? t(" · backup") : t(" · restore")}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
          {canCancel ? (
            <form action={cancelJob}>
              <input type="hidden" name="jobId" value={state.id} />
              <Button type="submit" variant="ghost" size="sm">
                <CirclePause />
                {t("Cancel")}
              </Button>
            </form>
          ) : null}
          {canResume ? (
            <form action={resumeJob}>
              <input type="hidden" name="jobId" value={state.id} />
              <Button type="submit" variant="outline" size="sm">
                <RotateCcw />
                {t("Resume")}
              </Button>
            </form>
          ) : null}
          {state.downloadReady ? (
            <Button asChild variant="brand" size="sm">
              <a href={`/api/backup/jobs/${state.id}/download`}>
                <Download />
                {t("Download")}
              </a>
            </Button>
          ) : null}
          {TERMINAL.includes(state.status) ? (
            <form action={deleteJob}>
              <input type="hidden" name="jobId" value={state.id} />
              <Button type="submit" variant="ghost" size="sm">
                <Trash2 />
                {t("Delete")}
              </Button>
            </form>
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
            {state.totalSteps > 0
              ? t("{done} of {total} steps · {percent}%", {
                  done: state.doneSteps,
                  total: state.totalSteps,
                  percent,
                })
              : t("Waiting for the first step")}
          </span>
          {size ? <span>{size}</span> : null}
        </div>
      </div>

      {counted.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {counted.map((category) => (
            <span
              key={category.key}
              className="rounded-full bg-surface px-3 py-1 text-xs text-muted-foreground"
            >
              {t.text(category.label)}: {category.count.toLocaleString()}
            </span>
          ))}
        </div>
      ) : null}

      {unstarted ? (
        <p className="rounded-2xl bg-surface px-4 py-3 text-sm text-muted-foreground">
          {t(
            "This file was uploaded but the restore was never started. Open",
          )}{" "}
          <Link
            href={backHref}
            className="font-medium text-foreground underline"
          >
            {t("Backup & restore")}
          </Link>{" "}
          {t("to upload it again and start it.")}
        </p>
      ) : null}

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
              <li key={`${index}-${warning.slice(0, 24)}`}>{warning}</li>
            ))}
          </ul>
          {state.warnings.length > 8 ? (
            <p className="mt-1 text-xs">
              {t("and {count} more.", { count: state.warnings.length - 8 })}
            </p>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
