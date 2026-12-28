"use client";

import * as React from "react";
import Link from "next/link";
import type { ExamStatus } from "@prisma/client";
import {
  CalendarClock,
  ClipboardList,
  Eye,
  Pencil,
  Search,
  Trash2,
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
import { useLocale, useT } from "@/i18n/client";
import { formatDate } from "@/i18n/format";
import type { Locale } from "@/i18n/locales";
import type { Translate } from "@/i18n/translate";
import { EXAM_STATUS_LABEL } from "@/lib/exam-status";
import type { PlanClassScope } from "@/lib/plan-pricing";
import { DeleteExamDialog } from "./delete-exam-dialog";
import {
  ExamDialog,
  type ExamDialogValues,
  type ExamOption,
} from "./exam-dialog";

export type ExamCardData = {
  id: string;
  name: string;
  nameBn: string | null;
  description: string | null;
  status: ExamStatus;
  academicYear: string | null;
  examTypeName: string | null;
  paperCount: number;
  slotCount: number;
  startDate: string | null;
  endDate: string | null;
  canEdit: boolean;
  canDelete: boolean;
  values: ExamDialogValues | null;
};

// Exam dates are stored at UTC midnight; parse them at local midnight so the
// calendar date never shifts by timezone.
function localDay(value: string) {
  return new Date(`${value.slice(0, 10)}T00:00:00`);
}

const STATUS_VARIANT = {
  SCHEDULED: "outline",
  RUNNING: "brand",
  COMPLETED: "success",
  ARCHIVED: "muted",
} as const;

const cardClass =
  "group flex min-w-0 flex-col gap-3 rounded-xl border border-border/70 bg-white p-4 shadow-2xs transition hover:border-brand/60";

function dateRange(
  startDate: string | null,
  endDate: string | null,
  locale: Locale,
  t: Translate,
) {
  if (!startDate && !endDate) return t("No dates");
  if (startDate && !endDate) return formatDate(locale, localDay(startDate));
  if (!startDate && endDate) {
    return t("Until {date}", { date: formatDate(locale, localDay(endDate)) });
  }
  return `${formatDate(locale, localDay(startDate!))} – ${formatDate(locale, localDay(endDate!))}`;
}

export function ExamsBrowser({
  exams,
  status,
  type,
  year,
  years,
  narrowed,
  clearHref,
  classes,
  subjects,
  pairs,
  examTypes,
  planScope,
}: {
  exams: ExamCardData[];
  status: string;
  type: string;
  year: string;
  years: string[];
  narrowed: boolean;
  clearHref: string;
  classes: ExamOption[];
  subjects: ExamOption[];
  pairs: { classId: string; subjectId: string }[];
  examTypes: ExamOption[];
  planScope: PlanClassScope;
}) {
  const t = useT();
  const locale = useLocale();
  const [query, setQuery] = React.useState("");
  const needle = query.trim().toLowerCase();

  const visible = needle
    ? exams.filter((exam) =>
        [
          exam.name,
          exam.nameBn ?? "",
          exam.academicYear ?? "",
          exam.examTypeName ?? "",
        ].some((value) => value.toLowerCase().includes(needle)),
      )
    : exams;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full max-w-md">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Search exams by name")}
            aria-label={t("Search exams by name")}
            className="h-10 pl-11 text-sm"
          />
        </div>
        <form
          key={`${status}:${type}:${year}`}
          method="get"
          className="flex flex-wrap items-center gap-2"
        >
          <div className="min-w-32 flex-1 sm:w-40 sm:flex-none">
            <Select name="status" defaultValue={status}>
              <SelectTrigger aria-label={t("Filter by status")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("All statuses")}</SelectItem>
                <SelectItem value="SCHEDULED">{t("Scheduled")}</SelectItem>
                <SelectItem value="RUNNING">{t("Running")}</SelectItem>
                <SelectItem value="COMPLETED">{t("Completed")}</SelectItem>
                <SelectItem value="ARCHIVED">{t("Archived")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-32 flex-1 sm:w-44 sm:flex-none">
            <Select name="type" defaultValue={type}>
              <SelectTrigger aria-label={t("Filter by exam type")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("All types")}</SelectItem>
                {examTypes.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-28 flex-1 sm:w-32 sm:flex-none">
            <Select name="year" defaultValue={year}>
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

      {exams.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={t("No matching exams")}
          description={t("Try a different search term, status or exam type.")}
          action={
            <Button asChild variant="outline" size="sm">
              <Link href={clearHref}>{t("Clear filters")}</Link>
            </Button>
          }
        />
      ) : visible.length === 0 ? (
        <p className="py-6 text-sm text-muted-foreground">
          {t("No exams match your search.")}
        </p>
      ) : (
        <div className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visible.map((exam) => {
            const meta = [exam.examTypeName, exam.academicYear]
              .filter(Boolean)
              .join(" · ");
            return (
            <div key={exam.id} className={cardClass}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={STATUS_VARIANT[exam.status]}
                      className="px-2.5 py-0 text-[11px]"
                    >
                      {t.text(EXAM_STATUS_LABEL[exam.status])}
                    </Badge>
                    {meta ? (
                      <span className="truncate text-xs text-muted-foreground">
                        {meta}
                      </span>
                    ) : null}
                  </div>
                  <h2 className="mt-2 truncate text-base font-semibold transition group-hover:text-brand-800">
                    <Link
                      href={`/exams/${exam.id}`}
                      className="rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                    >
                      {exam.name}
                    </Link>
                  </h2>
                  {exam.nameBn ? (
                    <p className="truncate text-xs text-muted-foreground">
                      {exam.nameBn}
                    </p>
                  ) : null}
                </div>
                <span className="shrink-0 rounded-lg bg-surface px-2.5 py-1 text-xs font-semibold text-brand-800 tabular-nums">
                  {t("{papers}/{slots} papers", {
                    papers: exam.paperCount,
                    slots: exam.slotCount,
                  })}
                </span>
              </div>

              <p className="line-clamp-2 min-h-10 text-sm text-muted-foreground">
                {exam.description || "—"}
              </p>

              <div className="mt-auto flex items-center justify-between gap-3 border-t border-border/60 pt-3">
                <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  <CalendarClock className="size-3.5 shrink-0" />
                  <span className="truncate">
                    {dateRange(exam.startDate, exam.endDate, locale, t)}
                  </span>
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    asChild
                    variant="ghost"
                    size="icon-sm"
                    title={t("Open exam")}
                  >
                    <Link
                      href={`/exams/${exam.id}`}
                      aria-label={`${t("Open exam")}: ${exam.name}`}
                    >
                      <Eye />
                    </Link>
                  </Button>
                  {exam.canEdit && exam.values ? (
                    <ExamDialog
                      mode="edit"
                      exam={exam.values}
                      classes={classes}
                      subjects={subjects}
                      pairs={pairs}
                      examTypes={examTypes}
                      planScope={planScope}
                      trigger={
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title={t("Edit exam")}
                          aria-label={`${t("Edit exam")}: ${exam.name}`}
                        >
                          <Pencil />
                        </Button>
                      }
                    />
                  ) : null}
                  {exam.canDelete ? (
                    <DeleteExamDialog
                      examId={exam.id}
                      examName={exam.name}
                      trigger={
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title={t("Delete exam")}
                          aria-label={`${t("Delete exam")}: ${exam.name}`}
                        >
                          <Trash2 className="text-destructive" />
                        </Button>
                      }
                    />
                  ) : null}
                </div>
              </div>
            </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
