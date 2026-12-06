"use client";

import * as React from "react";
import Link from "next/link";
import type { PaperStatus } from "@prisma/client";
import { Plus, Search, Settings2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";
import { PAPER_STATUS_LABEL, slotProgress } from "@/lib/exam-status";
import { SlotTargetsDialog } from "./slot-targets-dialog";

const paperStatusBadge = {
  DRAFT: "muted",
  IN_PROGRESS: "warning",
  COMPLETE: "brand",
  FINALIZED: "success",
} as const;

export type SubjectPaper = {
  id: string;
  title: string;
  setName: string | null;
  setNameBn: string | null;
  status: PaperStatus;
  itemCount: number;
};

export type SubjectSlot = {
  id: string;
  paperType: string;
  targetCount: number;
  targetMarks: number;
  selected: number;
  papers: SubjectPaper[];
};

export type SubjectCardData = {
  subjectId: string;
  subjectName: string;
  slots: SubjectSlot[];
};

export function SubjectBrowser({
  subjects,
  classLabel,
  canEdit,
  canCreatePaper,
}: {
  subjects: SubjectCardData[];
  classLabel: string;
  canEdit: boolean;
  canCreatePaper: boolean;
}) {
  const t = useT();
  const [query, setQuery] = React.useState("");
  const needle = query.trim().toLowerCase();
  const visible = needle
    ? subjects.filter((subject) =>
        subject.subjectName.toLowerCase().includes(needle),
      )
    : subjects;

  return (
    <div className="flex flex-col gap-4">
      <div className="relative w-full max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("Search subjects by name")}
          aria-label={t("Search subjects by name")}
          className="h-10 pl-11 text-sm"
        />
      </div>

      {visible.length === 0 ? (
        <p className="py-6 text-sm text-muted-foreground">
          {t("No subjects match your search.")}
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visible.map((subject) => {
            const selected = subject.slots.reduce(
              (sum, slot) => sum + slot.selected,
              0,
            );
            const target = subject.slots.reduce(
              (sum, slot) => sum + slot.targetCount,
              0,
            );
            const subjectProgress = slotProgress(selected, target);
            return (
              <div
                key={subject.subjectId}
                className="flex flex-col gap-4 rounded-2xl border border-border/70 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="min-w-0 truncate text-base font-semibold">
                    {subject.subjectName}
                  </h2>
                  <span className="shrink-0 rounded-lg bg-surface px-2.5 py-1 text-xs font-semibold text-brand-800 tabular-nums">
                    {subjectProgress.selected}/{subjectProgress.target}
                  </span>
                </div>

                <div className="flex flex-col divide-y divide-border/60">
                  {subject.slots.map((slot) => {
                    const progress = slotProgress(
                      slot.selected,
                      slot.targetCount,
                    );
                    return (
                      <div
                        key={slot.id}
                        data-slot-paper-type={slot.paperType}
                        className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Badge variant="outline">{slot.paperType}</Badge>
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {t("{count} questions · {marks} marks", {
                                count: slot.targetCount,
                                marks: slot.targetMarks,
                              })}
                            </span>
                          </div>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {progress.selected}/{progress.target}
                          </span>
                        </div>

                        <div className="h-2 w-full overflow-hidden rounded-full bg-surface-alt">
                          <div
                            className="h-full rounded-full bg-brand"
                            style={{ width: `${progress.percent}%` }}
                          />
                        </div>

                        {slot.papers.length ? (
                          <div className="flex flex-col gap-1">
                            {slot.papers.map((paper) => (
                              <Link
                                key={paper.id}
                                href={`/papers/${paper.id}/edit`}
                                className="flex items-center gap-2 hover:underline"
                              >
                                <Badge
                                  variant={paperStatusBadge[paper.status]}
                                >
                                  {t.text(PAPER_STATUS_LABEL[paper.status])}
                                </Badge>
                                <span className="min-w-0 flex-1 truncate text-xs">
                                  {paper.setName ||
                                    paper.setNameBn ||
                                    paper.title}
                                </span>
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  {paper.itemCount}
                                </span>
                              </Link>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {t("Not started")}
                          </span>
                        )}

                        <div className="flex flex-wrap items-center justify-end gap-1">
                          {canEdit ? (
                            <SlotTargetsDialog
                              slotId={slot.id}
                              label={`${classLabel} ${subject.subjectName} ${slot.paperType}`}
                              targetCount={slot.targetCount}
                              targetMarks={slot.targetMarks}
                              trigger={
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  title={t("Edit targets")}
                                  aria-label={`${t("Edit targets")}: ${subject.subjectName} ${slot.paperType}`}
                                >
                                  <Settings2 />
                                </Button>
                              }
                            />
                          ) : null}
                          {canCreatePaper ? (
                            <Button asChild size="sm" variant="outline">
                              <Link href={`/create?slot=${slot.id}`}>
                                {t("New set")}
                                <Plus />
                              </Link>
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
