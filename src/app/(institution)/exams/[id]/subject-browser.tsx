"use client";

import * as React from "react";
import Link from "next/link";
import type { PaperStatus } from "@prisma/client";
import { Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";
import { PAPER_STATUS_LABEL } from "@/lib/exam-status";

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
  questionCount: number;
  marks: number;
  papers: SubjectPaper[];
};

export type SubjectCardData = {
  subjectId: string;
  subjectName: string;
  slots: SubjectSlot[];
};

export function SubjectBrowser({
  subjects,
  canCreatePaper,
}: {
  subjects: SubjectCardData[];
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
            const questions = subject.slots.reduce(
              (sum, slot) => sum + slot.questionCount,
              0,
            );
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
                    {t("{count} questions", { count: questions })}
                  </span>
                </div>

                <div className="flex flex-col divide-y divide-border/60">
                  {subject.slots.map((slot) => {
                    return (
                      <div
                        key={slot.id}
                        data-slot-paper-type={slot.paperType}
                        className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Badge variant="outline">{slot.paperType}</Badge>
                            {slot.papers.length ? (
                              <span className="text-xs text-muted-foreground tabular-nums">
                                {t("{count} questions · {marks} marks", {
                                  count: slot.questionCount,
                                  marks: slot.marks,
                                })}
                              </span>
                            ) : null}
                          </div>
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
