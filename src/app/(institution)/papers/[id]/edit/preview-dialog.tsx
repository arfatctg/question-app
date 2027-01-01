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
import { useLocale, useT } from "@/i18n/client";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import {
  groupHeading,
  groupMarksFormula,
  groupMetaLine,
  groupPickNote,
  groupNumbering,
  isGapFillGroup,
  isGroupedGroup,
  inlineItemHtml,
  isMatchingColumnsGroup,
  isPartGroup,
  isPunctuationGroup,
  isSentenceOrderGroup,
  isTableCompletionGroup,
  partPlacements,
  partsBefore,
  type PaperGroup,
} from "@/lib/paper-groups";
import { sanitizeRichHtml } from "@/lib/questions";
import { cn } from "@/lib/utils";
import type { PaperBuilderItem } from "@/lib/paper-types";

export function PreviewDialog({
  open,
  onOpenChange,
  paper,
  items,
  groups,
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
  groups: PaperGroup[];
}) {
  const t = useT();
  const locale = useLocale();
  const bengali = locale === "bn";
  const [showAnswers, setShowAnswers] = React.useState(false);
  const numbering = React.useMemo(
    () => groupNumbering(groups, bengali),
    [groups, bengali],
  );
  const placements = React.useMemo(() => partPlacements(groups), [groups]);
  const format = (value: number) =>
    bengali ? toBengaliDigits(value) : String(value);

  const partBanner = (group: PaperGroup) => (
    <div
      className={cn(
        "rounded-md border px-4 py-2.5 text-sm",
        group.partBold !== false ? "font-bold" : "font-normal",
        group.partBackground !== false
          ? "border-neutral-900 bg-neutral-900 text-white"
          : "border-border/60 bg-card text-foreground",
        group.partAlign === "center"
          ? "text-center"
          : group.partAlign === "right"
            ? "text-right"
            : "text-left",
      )}
    >
      {group.title.trim() || t("Part title")}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl gap-0">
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

        {groups.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {t("This paper has no questions yet.")}
          </p>
        ) : (
          <div className="flex flex-col">
            {groups.map((group) => {
              if (isPartGroup(group.key)) {
                if (placements.has(group.key)) return null;
                return <div key={group.key}>{partBanner(group)}</div>;
              }
              const heading = groupHeading(group, bengali);
              const showHeading =
                !group.hideTitle &&
                ((!isGapFillGroup(group.key) &&
                  !isPunctuationGroup(group.key) &&
                  !isTableCompletionGroup(group.items) &&
                  !isMatchingColumnsGroup(group.items) &&
                  !isSentenceOrderGroup(group.items)) ||
                  Boolean(group.title.trim()));
              const pick = showHeading
                ? groupPickNote(group, bengali, format)
                : "";
              const headingText = pick ? `${heading} ${pick}` : heading;
              const note = showHeading
                ? group.instruction.trim()
                : groupMetaLine(group, bengali, format);

              if (isGroupedGroup(group)) {
                const number = numbering.group.get(group.key);
                return (
                  <section key={group.key} className="flex flex-col">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0">
                      <span className="shrink-0 text-sm font-semibold tabular-nums text-muted-foreground">
                        {number != null ? `${format(number)}.` : ""}
                      </span>
                      {showHeading ? (
                        <h3 className="text-sm font-semibold">{headingText}</h3>
                      ) : null}
                      {note ? (
                        <span className="text-xs text-muted-foreground">{note}</span>
                      ) : null}
                      <span className="ml-auto shrink-0 text-xs font-bold">
                        {groupMarksFormula(group, format)}
                      </span>
                    </div>
                    {group.display === "inline" ? (
                      <div className="pl-6 text-sm leading-relaxed">
                        {group.items.map((item, idx) => (
                          <React.Fragment key={item.questionId}>
                            {partsBefore(
                              groups,
                              placements,
                              group.key,
                              item.questionId,
                            ).map((part) => (
                              <div key={part.key}>{partBanner(part)}</div>
                            ))}
                            {idx > 0 ? ", " : null}
                            <span
                              className="inline [&_p]:inline [&_p]:m-0"
                              dangerouslySetInnerHTML={{
                                __html: sanitizeRichHtml(
                                  inlineItemHtml(item.snapshot.payload),
                                ),
                              }}
                            />
                          </React.Fragment>
                        ))}
                      </div>
                    ) : (
                      <ol className="flex flex-col pl-6">
                        {group.items.map((item) => (
                          <React.Fragment key={item.questionId}>
                            {partsBefore(
                              groups,
                              placements,
                              group.key,
                              item.questionId,
                            ).map((part) => (
                              <li key={part.key} className="list-none">
                                {partBanner(part)}
                              </li>
                            ))}
                            <li className="flex gap-3">
                              <span className="w-8 shrink-0 text-sm font-medium text-muted-foreground">
                                ({numbering.sub.get(item.questionId) ?? ""})
                              </span>
                              <div className="min-w-0 flex-1">
                                <QuestionBody
                                  payload={item.snapshot.payload}
                                  showAnswers={showAnswers}
                                  language={item.snapshot.language}
                                  showMarks={!group.hideMarks}
                                  marks={item.marks}
                                  questionTypeKey={item.snapshot.questionTypeKey}
                                />
                              </div>
                            </li>
                          </React.Fragment>
                        ))}
                      </ol>
                    )}
                  </section>
                );
              }

              return (
                <section key={group.key} className="flex flex-col">
                  {showHeading || note ? (
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0">
                      {showHeading ? (
                        <h3 className="text-sm font-semibold">{headingText}</h3>
                      ) : null}
                      {note ? (
                        <span className="text-xs text-muted-foreground">
                          {note}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                  <ol className="flex flex-col">
                    {group.items.map((item) => (
                      <React.Fragment key={item.questionId}>
                        {partsBefore(
                          groups,
                          placements,
                          group.key,
                          item.questionId,
                        ).map((part) => (
                          <li key={part.key} className="list-none">
                            {partBanner(part)}
                          </li>
                        ))}
                        <li className="flex gap-3">
                          <span className="w-6 shrink-0 text-sm font-medium text-muted-foreground tabular-nums">
                            {format(numbering.question.get(item.questionId) ?? 1)}.
                          </span>
                          <div className="min-w-0 flex-1">
                            <QuestionBody
                              payload={item.snapshot.payload}
                              showAnswers={showAnswers}
                              language={item.snapshot.language}
                              showMarks={!group.hideMarks}
                              marks={item.marks}
                              questionTypeKey={item.snapshot.questionTypeKey}
                            />
                          </div>
                        </li>
                      </React.Fragment>
                    ))}
                  </ol>
                </section>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
