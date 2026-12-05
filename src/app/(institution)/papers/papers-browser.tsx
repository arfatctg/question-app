"use client";

import * as React from "react";
import Link from "next/link";
import type { ExamStatus, PaperStatus, PaperType } from "@prisma/client";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  Eye,
  Files,
  FileText,
  Search,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLocale, useT } from "@/i18n/client";
import { formatDate } from "@/i18n/format";
import {
  EXAM_STATUS_LABEL,
  PAPER_STATUS_LABEL,
  PAPER_TYPE_LABEL,
} from "@/lib/exam-status";
import { DeletePaperDialog } from "./delete-paper-dialog";

export type ExamCard = {
  id: string;
  name: string;
  academicYear: string | null;
  status: ExamStatus | null;
  paperCount: number;
  classCount: number;
  href: string;
};

export type ClassCard = {
  id: string;
  name: string;
  paperCount: number;
  href: string;
};

export type PaperCard = {
  id: string;
  title: string;
  setLabel: string;
  paperType: PaperType;
  status: PaperStatus;
  totalMarks: number;
  updatedAt: string;
  className: string;
  subjectName: string;
  examName: string | null;
  itemCount: number;
  targetCount: number | null;
  targetMarks: number | null;
};

type Level = "exams" | "classes" | "papers";

const STATUS_VARIANT = {
  DRAFT: "muted",
  IN_PROGRESS: "brand",
  COMPLETE: "success",
  FINALIZED: "outline",
} as const;

const cardClass =
  "group flex flex-col justify-between gap-4 rounded-2xl border border-border/70 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] transition hover:border-brand/60";

export function PapersBrowser({
  level,
  exams,
  classes,
  papers,
  examId,
  classId,
  status,
  year,
  years,
  narrowed,
  clearHref,
  canDelete,
}: {
  level: Level;
  exams: ExamCard[];
  classes: ClassCard[];
  papers: PaperCard[];
  examId: string;
  classId: string;
  status: PaperStatus | "all";
  year: string;
  years: string[];
  narrowed: boolean;
  clearHref: string;
  canDelete: boolean;
}) {
  const t = useT();
  const [query, setQuery] = React.useState("");
  const needle = query.trim().toLowerCase();

  const visibleExams = needle
    ? exams.filter((exam) =>
        [exam.name, exam.academicYear ?? ""].some((value) =>
          value.toLowerCase().includes(needle),
        ),
      )
    : exams;

  const visibleClasses = needle
    ? classes.filter((klass) => klass.name.toLowerCase().includes(needle))
    : classes;

  const visiblePapers = needle
    ? papers.filter((paper) =>
        [
          paper.title,
          paper.setLabel,
          paper.className,
          paper.subjectName,
          paper.examName ?? "",
        ].some((value) => value.toLowerCase().includes(needle)),
      )
    : papers;

  const placeholder =
    level === "exams"
      ? t("Search exams by name")
      : level === "classes"
        ? t("Search classes by name")
        : t("Search papers by title");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full max-w-md">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            className="h-10 pl-11 text-sm"
          />
        </div>
        <form method="get" className="flex flex-wrap items-center gap-2">
          {examId ? <input type="hidden" name="examId" value={examId} /> : null}
          {classId ? (
            <input type="hidden" name="classId" value={classId} />
          ) : null}
          <div className="w-40">
            <Select name="status" defaultValue={status}>
              <SelectTrigger aria-label={t("Filter by status")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("All statuses")}</SelectItem>
                <SelectItem value="DRAFT">{t("Draft")}</SelectItem>
                <SelectItem value="IN_PROGRESS">{t("In progress")}</SelectItem>
                <SelectItem value="COMPLETE">{t("Complete")}</SelectItem>
                <SelectItem value="FINALIZED">{t("Finalised")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="w-32">
            <Select name="year" defaultValue={year || "all"}>
              <SelectTrigger aria-label={t("Filter by academic year")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("All years")}</SelectItem>
                {years.map((value) => (
                  <SelectItem key={value} value={value}>
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" variant="outline" size="sm">
            {t("Apply filters")}
          </Button>
          {narrowed ? (
            <Button asChild variant="ghost" size="sm">
              <Link href={clearHref}>
                <X />
                {t("Clear")}
              </Link>
            </Button>
          ) : null}
        </form>
      </div>

      {level === "exams" ? (
        exams.length === 0 ? (
          <EmptyState
            icon={Files}
            title={t("No papers yet")}
            description={t(
              "Create an exam, open a class-subject slot and start building a paper there.",
            )}
            action={
              <Button asChild variant="outline" size="sm">
                <Link href="/exams">{t("Go to exams")}</Link>
              </Button>
            }
          />
        ) : visibleExams.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">
            {t("No exams match your search.")}
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visibleExams.map((exam) => {
              const badge = [
                exam.status ? t.text(EXAM_STATUS_LABEL[exam.status]) : null,
                exam.academicYear,
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <Link key={exam.id} href={exam.href} className={cardClass}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      {badge ? (
                        <Badge
                          variant="success"
                          className="px-2.5 py-0 text-[11px]"
                        >
                          {badge}
                        </Badge>
                      ) : null}
                      <h2 className="mt-2 truncate text-base font-semibold transition group-hover:text-brand-800">
                        {exam.name}
                      </h2>
                    </div>
                    <span className="shrink-0 rounded-lg bg-surface px-2.5 py-1 text-xs font-semibold text-brand-800">
                      {t.plural(exam.paperCount, {
                        one: "{count} paper",
                        other: "{count} papers",
                      })}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-border/60 pt-3 text-xs text-muted-foreground">
                    <span>
                      {t.plural(exam.classCount, {
                        one: "{count} class",
                        other: "{count} classes",
                      })}
                    </span>
                    <span className="flex items-center gap-1 font-semibold text-foreground">
                      {t("View classes")}
                      <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )
      ) : level === "classes" ? (
        classes.length === 0 ? (
          <EmptyState
            icon={Files}
            title={t("No papers in this exam yet")}
            description={t(
              "Create an exam, open a class-subject slot and start building a paper there.",
            )}
          />
        ) : visibleClasses.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">
            {t("No classes match your search.")}
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {visibleClasses.map((klass) => (
              <Link key={klass.id} href={klass.href} className={cardClass}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-base font-semibold transition group-hover:text-brand-800">
                    {klass.name}
                  </span>
                  <Badge variant="success" className="px-2.5 py-0 text-[11px]">
                    {t.plural(klass.paperCount, {
                      one: "{count} paper",
                      other: "{count} papers",
                    })}
                  </Badge>
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{t("View papers")}</span>
                  <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                </div>
              </Link>
            ))}
          </div>
        )
      ) : (
        <PaperTabs
          papers={visiblePapers}
          searching={Boolean(needle)}
          narrowed={narrowed}
          clearHref={clearHref}
          canDelete={canDelete}
        />
      )}
    </div>
  );
}

function PaperTabs({
  papers,
  searching,
  narrowed,
  clearHref,
  canDelete,
}: {
  papers: PaperCard[];
  searching: boolean;
  narrowed: boolean;
  clearHref: string;
  canDelete: boolean;
}) {
  const t = useT();
  const cq = papers.filter((paper) => paper.paperType === "CQ");
  const mcq = papers.filter((paper) => paper.paperType === "MCQ");
  const mixed = papers.filter((paper) => paper.paperType === "MIXED");

  return (
    <Tabs defaultValue="cq" className="flex flex-col gap-4">
      <TabsList className="w-full max-w-md">
        <TabsTrigger value="cq">
          {t("CQ")} · {cq.length}
        </TabsTrigger>
        <TabsTrigger value="mcq">
          {t("MCQ")} · {mcq.length}
        </TabsTrigger>
        <TabsTrigger value="mixed">
          {t("Primary")} · {mixed.length}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="cq">
        <PaperRows
          papers={cq}
          type="CQ"
          searching={searching}
          narrowed={narrowed}
          clearHref={clearHref}
          canDelete={canDelete}
        />
      </TabsContent>
      <TabsContent value="mcq">
        <PaperRows
          papers={mcq}
          type="MCQ"
          searching={searching}
          narrowed={narrowed}
          clearHref={clearHref}
          canDelete={canDelete}
        />
      </TabsContent>
      <TabsContent value="mixed">
        <PaperRows
          papers={mixed}
          type="MIXED"
          searching={searching}
          narrowed={narrowed}
          clearHref={clearHref}
          canDelete={canDelete}
        />
      </TabsContent>
    </Tabs>
  );
}

function PaperRows({
  papers,
  type,
  searching,
  narrowed,
  clearHref,
  canDelete,
}: {
  papers: PaperCard[];
  type: PaperType;
  searching: boolean;
  narrowed: boolean;
  clearHref: string;
  canDelete: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const typeLabel = t.text(PAPER_TYPE_LABEL[type]);

  if (papers.length === 0) {
    if (searching) {
      return (
        <p className="py-6 text-sm text-muted-foreground">
          {t("No papers match your search.")}
        </p>
      );
    }
    return (
      <EmptyState
        icon={Files}
        title={
          narrowed
            ? t("No matching {type} papers", { type: typeLabel })
            : t("No {type} papers yet", { type: typeLabel })
        }
        description={
          narrowed
            ? t("Try a different search term or clear the filters.")
            : t(
                "Create an exam, open a class-subject slot and start building a paper there.",
              )
        }
        action={
          <Button asChild variant="outline" size="sm">
            <Link href={narrowed ? clearHref : "/exams"}>
              {narrowed ? t("Clear filters") : t("Go to exams")}
            </Link>
          </Button>
        }
      />
    );
  }

  return (
    <ul className="flex flex-col gap-3">
      {papers.map((paper) => (
        <li key={paper.id}>
          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-border/70 bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] transition hover:border-foreground/20 xl:flex-row xl:items-center">
            <Link
              href={`/papers/${paper.id}/edit`}
              className="flex min-w-0 items-start gap-3.5 sm:items-center"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-brand/20 bg-brand/5 text-brand">
                <FileText className="size-5" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="truncate text-sm font-semibold md:text-[15px]">
                    {paper.title}
                  </h3>
                  {paper.setLabel ? (
                    <Badge variant="outline" className="px-2 py-0 text-xs">
                      {paper.setLabel}
                    </Badge>
                  ) : null}
                  <Badge variant={STATUS_VARIANT[paper.status]}>
                    {t.text(PAPER_STATUS_LABEL[paper.status])}
                  </Badge>
                </div>
                <p className="mt-1 truncate text-xs text-muted-foreground">
                  {paper.className} · {paper.subjectName}
                  {paper.examName ? ` · ${paper.examName}` : ""}
                </p>
              </div>
            </Link>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border/60 pt-3 text-xs xl:shrink-0 xl:justify-end xl:gap-6 xl:border-t-0 xl:pt-0">
              <span className="font-semibold tabular-nums">
                {paper.itemCount}
                {paper.targetCount !== null ? ` / ${paper.targetCount}` : ""}{" "}
                {t("questions")}
              </span>
              <span className="font-semibold tabular-nums">
                {paper.totalMarks}
                {paper.targetMarks !== null ? ` / ${paper.targetMarks}` : ""}{" "}
                {t("marks")}
              </span>
              <span className="hidden items-center gap-1.5 text-muted-foreground sm:flex">
                <CalendarClock className="size-3.5" />
                {formatDate(locale, paper.updatedAt)}
              </span>
              <div className="flex items-center gap-1">
                <Button asChild variant="ghost" size="icon-sm">
                  <Link
                    href={`/papers/${paper.id}/preview`}
                    aria-label={`${t("Preview")} ${paper.title}`}
                    title={t("Print preview")}
                  >
                    <Eye />
                  </Link>
                </Button>
                <Button asChild variant="ghost" size="icon-sm">
                  <Link
                    href={`/papers/${paper.id}/edit`}
                    aria-label={`${t("Edit")} ${paper.title}`}
                  >
                    <ArrowUpRight />
                  </Link>
                </Button>
                {canDelete ? (
                  <DeletePaperDialog
                    paperId={paper.id}
                    paperTitle={paper.title}
                  />
                ) : null}
              </div>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
