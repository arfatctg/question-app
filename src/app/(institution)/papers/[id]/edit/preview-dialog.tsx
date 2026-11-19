"use client";

import * as React from "react";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { QuestionBody } from "@/components/questions/question-body";
import { useT } from "@/i18n/client";
import type { PaperBuilderItem } from "@/lib/paper-types";

export function PreviewDialog({
  open,
  onOpenChange,
  paper,
  items,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  paper: {
    title: string;
    paperType: string;
    className: string;
    subjectName: string;
    examName: string | null;
    setLabel?: string | null;
    totalMarks: number;
    durationMin: number | null;
    instructions: string | null;
  };
  items: PaperBuilderItem[];
}) {
  const t = useT();
  const [showAnswers, setShowAnswers] = React.useState(false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{paper.title || t("Untitled paper")}</DialogTitle>
          <DialogDescription>
            {paper.examName ? `${paper.examName} · ` : ""}
            {paper.className} · {paper.subjectName}
            {paper.setLabel ? ` · ${paper.setLabel}` : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="outline">{paper.paperType}</Badge>
          <span>
            {items.length} {t("questions")}
          </span>
          <span aria-hidden>·</span>
          <span>
            {paper.totalMarks} {t("marks")}
          </span>
          {paper.durationMin ? (
            <>
              <span aria-hidden>·</span>
              <span>
                {paper.durationMin} {t("minutes")}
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

        {paper.instructions ? (
          <p className="rounded-2xl bg-surface-alt px-3 py-2 text-sm text-muted-foreground">
            {paper.instructions}
          </p>
        ) : null}

        {items.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {t("This paper has no questions yet.")}
          </p>
        ) : (
          <ol className="flex flex-col gap-5">
            {items.map((item, index) => (
              <li key={item.questionId} className="flex gap-3">
                <span className="w-6 shrink-0 text-sm font-medium text-muted-foreground tabular-nums">
                  {index + 1}.
                </span>
                <div className="min-w-0 flex-1">
                  <QuestionBody
                    payload={item.snapshot.payload}
                    showAnswers={showAnswers}
                    language={item.snapshot.language}
                  />
                  <p className="mt-1 text-right text-xs text-muted-foreground tabular-nums">
                    {item.marks}{" "}
                    {t.plural(item.marks, { one: "mark", other: "marks" })}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  );
}
