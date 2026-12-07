"use client";

import * as React from "react";
import { ArrowLeft, History, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { QuestionBody } from "@/components/questions/question-body";
import { useLocale, useT } from "@/i18n/client";
import { formatDateTime } from "@/i18n/format";
import { loadPaperVersion } from "@/lib/paper-actions";
import type {
  PaperVersionMeta,
  PaperVersionSnapshot,
} from "@/lib/paper-types";

export function VersionsDialog({
  open,
  onOpenChange,
  versions,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  versions: PaperVersionMeta[];
}) {
  const t = useT();
  const locale = useLocale();
  const [selected, setSelected] = React.useState<PaperVersionMeta | null>(null);
  const [snapshot, setSnapshot] = React.useState<PaperVersionSnapshot | null>(
    null,
  );
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [showAnswers, setShowAnswers] = React.useState(false);

  React.useEffect(() => {
    if (!open) {
      setSelected(null);
      setSnapshot(null);
      setError(null);
      setShowAnswers(false);
    }
  }, [open]);

  async function openVersion(version: PaperVersionMeta) {
    setSelected(version);
    setSnapshot(null);
    setError(null);
    setLoading(true);
    try {
      const result = await loadPaperVersion(version.id);
      if (result.ok) setSnapshot(result.snapshot);
      else setError(result.error);
    } catch {
      setError(t("Could not load that version."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next || !loading) onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {selected ? (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("Back to versions")}
                onClick={() => {
                  setSelected(null);
                  setSnapshot(null);
                  setError(null);
                }}
              >
                <ArrowLeft />
              </Button>
            ) : (
              <History className="size-4 text-muted-foreground" />
            )}
            {selected
              ? t("Version {version}", { version: selected.version })
              : t("Paper versions")}
          </DialogTitle>
          <DialogDescription>
            {selected
              ? `${formatDateTime(locale, selected.createdAt)}${
                  selected.createdByName ? ` · ${selected.createdByName}` : ""
                }${selected.reason ? ` · ${selected.reason}` : ""}`
              : t("Every finalised copy of this paper, newest first.")}
          </DialogDescription>
        </DialogHeader>

        {selected ? (
          loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </div>
          ) : error ? (
            <p className="py-8 text-center text-sm text-danger" role="alert">
              {error}
            </p>
          ) : snapshot ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="outline">{snapshot.paper.paperType}</Badge>
                <span>
                  {snapshot.items.length} {t("questions")}
                </span>
                <span aria-hidden>·</span>
                <span>
                  {snapshot.paper.totalMarks} {t("marks")}
                </span>
                {snapshot.paper.durationMin ? (
                  <>
                    <span aria-hidden>·</span>
                    <span>
                      {snapshot.paper.durationMin} {t("minutes")}
                    </span>
                  </>
                ) : null}
                <label className="ml-auto flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    className="accent-brand"
                    checked={showAnswers}
                    onChange={(event) => setShowAnswers(event.target.checked)}
                  />
                  {t("Show answers")}
                </label>
              </div>
              {snapshot.paper.instructions ? (
                <p className="rounded-2xl bg-surface-alt px-3 py-2 text-sm text-muted-foreground">
                  {snapshot.paper.instructions}
                </p>
              ) : null}
              <ol className="flex flex-col gap-5">
                {snapshot.items.map((item, index) => (
                  <li key={`${item.questionId}-${index}`} className="flex gap-3">
                    <span className="w-6 shrink-0 text-sm font-medium text-muted-foreground tabular-nums">
                      {index + 1}.
                    </span>
                    <div className="min-w-0 flex-1">
                      <QuestionBody
                        payload={item.snapshot.payload}
                        showAnswers={showAnswers}
                        language={item.snapshot.language}
                        questionTypeKey={item.snapshot.questionTypeKey}
                      />
                      <p className="mt-1 text-right text-xs text-muted-foreground tabular-nums">
                        {item.marks}{" "}
                        {t.plural(item.marks, { one: "mark", other: "marks" })}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ) : null
        ) : versions.length === 0 ? (
          <div className="flex flex-col items-center gap-1 py-10 text-center">
            <History className="size-5 text-muted-foreground" />
            <p className="text-sm font-medium">{t("No versions yet")}</p>
            <p className="max-w-xs text-xs text-muted-foreground">
              {t(
                "Finalise the paper to save a version you can always come back to.",
              )}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border/60">
            {versions.map((version) => (
              <li key={version.id}>
                <button
                  type="button"
                  onClick={() => void openVersion(version)}
                  className="flex w-full flex-wrap items-center justify-between gap-2 py-3 text-left transition hover:text-brand"
                >
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium">
                      {t("Version {version}", { version: version.version })}
                      {version.reason ? (
                        <span className="ml-2 font-normal text-muted-foreground">
                          {version.reason}
                        </span>
                      ) : null}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {formatDateTime(locale, version.createdAt)}
                      {version.createdByName
                        ? ` · ${version.createdByName}`
                        : ""}
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {version.itemCount} {t("questions")} · {version.totalMarks}{" "}
                    {t("marks")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
