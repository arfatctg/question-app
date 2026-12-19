"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Award, ClipboardEdit, Download, Printer } from "lucide-react";
import {
  TranscriptCard,
  type TranscriptLang,
  type TranscriptStudentExtra,
} from "@/components/exams/transcript-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { useLocale, useT } from "@/i18n/client";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import {
  computeHighestBySubject,
  type GpaScaleBand,
  type StudentResultSummary,
} from "@/lib/results";

const SELECT_CLASS =
  "h-10 rounded-xl border border-border/70 bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/25";

export function ResultsDirectory({
  institution,
  years,
  selectedYear,
  classes,
  exams,
  selectedClassId,
  selectedClassName,
  selectedExamId,
  activeExam,
  summaries,
  studentExtras = {},
}: {
  institution: {
    name: string;
    nameBn: string | null;
    address: string | null;
    principalName: string | null;
    logoUrl?: string | null;
  };
  years: string[];
  selectedYear: string;
  classes: { id: string; name: string; nameBn: string }[];
  exams: {
    id: string;
    name: string;
    academicYear: string;
    countsForResult: boolean;
  }[];
  selectedClassId: string;
  selectedClassName: string;
  selectedExamId: string;
  activeExam: {
    id: string;
    name: string;
    nameBn?: string | null;
    academicYear: string;
    countsForResult: boolean;
    gpaScale?: GpaScaleBand[];
  } | null;
  summaries: StudentResultSummary[];
  studentExtras?: Record<string, TranscriptStudentExtra>;
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [view, setView] = React.useState<"merit" | "cards">("merit");
  const [cardLang, setCardLang] = React.useState<TranscriptLang>("bn");
  const [cardLayout, setCardLayout] = React.useState<
    "1-portrait" | "2-landscape"
  >("1-portrait");

  const num = React.useCallback(
    (value: string | number) =>
      locale === "bn" ? toBengaliDigits(value) : String(value),
    [locale],
  );

  const highestBySubject = React.useMemo(
    () => computeHighestBySubject(summaries),
    [summaries],
  );

  const activeClassObj = classes.find((c) => c.id === selectedClassId);
  const classLabelForCard =
    cardLang === "bn"
      ? activeClassObj?.nameBn || selectedClassName
      : activeClassObj?.name || selectedClassName;

  const meritOrdered = React.useMemo(() => {
    return [...summaries].sort((a, b) => {
      if (a.passed !== b.passed) return a.passed ? -1 : 1;
      if (a.meritPosition != null && b.meritPosition != null) {
        return a.meritPosition - b.meritPosition;
      }
      if (b.totalObtained !== a.totalObtained) {
        return b.totalObtained - a.totalObtained;
      }
      return a.rollNumber - b.rollNumber;
    });
  }, [summaries]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 print:hidden">
        <PageHeader
          title={t("Results")}
          description={t("Select a class and exam to view results.")}
          actions={
            activeExam ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button asChild variant="outline">
                  <Link
                    href={`/exams/${activeExam.id}/marks?classId=${selectedClassId}`}
                  >
                    <ClipboardEdit />
                    {t("Enter marks")}
                  </Link>
                </Button>
                <Button
                  variant="outline"
                  disabled={summaries.length === 0}
                  onClick={() => window.print()}
                >
                  <Printer />
                  {view === "cards"
                    ? t("Print result cards")
                    : t("Print merit list")}
                </Button>
                <Button
                  asChild
                  variant="brand"
                  disabled={summaries.length === 0}
                >
                  <a
                    href={`/api/exams/${activeExam.id}/pdf?kind=results&classId=${encodeURIComponent(selectedClassId)}&view=${view}&lang=${cardLang}&layout=${cardLayout}`}
                  >
                    <Download />
                    {t("Export PDF")}
                  </a>
                </Button>
              </div>
            ) : null
          }
        />

        <Card className="p-4">
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label={t("Academic year")}
              value={selectedYear}
              onChange={(e) =>
                router.push(
                  `/results?year=${encodeURIComponent(e.target.value)}&classId=${encodeURIComponent(selectedClassId)}`,
                )
              }
              className={SELECT_CLASS}
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {num(y)}
                </option>
              ))}
            </select>

            <select
              aria-label={t("Class")}
              value={selectedClassId}
              onChange={(e) =>
                router.push(
                  `/results?year=${encodeURIComponent(selectedYear)}&classId=${encodeURIComponent(e.target.value)}`,
                )
              }
              className={SELECT_CLASS}
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nameBn} · {c.name}
                </option>
              ))}
            </select>

            <select
              aria-label={t("Exam")}
              value={selectedExamId}
              disabled={exams.length === 0}
              onChange={(e) =>
                router.push(
                  `/results?year=${encodeURIComponent(selectedYear)}&classId=${encodeURIComponent(selectedClassId)}&examId=${encodeURIComponent(e.target.value)}`,
                )
              }
              className={SELECT_CLASS}
            >
              {exams.length === 0 ? (
                <option value="">{t("No exams found for this class.")}</option>
              ) : (
                exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.name} ({num(ex.academicYear)})
                  </option>
                ))
              )}
            </select>

            {activeExam ? (
              <div className="ml-auto inline-flex h-10 items-center rounded-full bg-surface p-1">
                <button
                  type="button"
                  onClick={() => setView("merit")}
                  className={`rounded-full px-4 py-1.5 text-xs font-medium transition ${
                    view === "merit"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t("Merit")}
                </button>
                <button
                  type="button"
                  onClick={() => setView("cards")}
                  className={`rounded-full px-4 py-1.5 text-xs font-medium transition ${
                    view === "cards"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t("Result cards")}
                </button>
              </div>
            ) : null}
          </div>
          {activeExam && view === "cards" ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
              <div className="inline-flex h-9 items-center rounded-full bg-surface p-1">
                <button
                  type="button"
                  onClick={() => setCardLang("bn")}
                  className={`font-bengali rounded-full px-3 py-1 text-xs font-medium transition ${
                    cardLang === "bn"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  বাংলা
                </button>
                <button
                  type="button"
                  onClick={() => setCardLang("en")}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                    cardLang === "en"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  English
                </button>
              </div>
              <div className="inline-flex h-9 items-center rounded-full bg-surface p-1">
                <button
                  type="button"
                  onClick={() => setCardLayout("1-portrait")}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                    cardLayout === "1-portrait"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t("1 / sheet (Portrait)")}
                </button>
                <button
                  type="button"
                  onClick={() => setCardLayout("2-landscape")}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                    cardLayout === "2-landscape"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t("2 / sheet (Landscape)")}
                </button>
              </div>
            </div>
          ) : null}
        </Card>
      </div>

      {activeExam && view === "cards" ? (
        <style media="print">{`@page { size: A4 ${cardLayout === "2-landscape" ? "landscape" : "portrait"}; margin: 8mm; }`}</style>
      ) : null}

      {!activeExam ? (
        <Card className="p-6">
          <EmptyState
            icon={Award}
            title={t("No exams found for this class.")}
            description={t("Select a class and exam to view results.")}
          />
        </Card>
      ) : summaries.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon={Award}
            title={t("No active students in the source class.")}
            description={t("Select a class and exam to view results.")}
          />
        </Card>
      ) : view === "merit" ? (
        <Card className="print:border-0 print:shadow-none">
          <CardContent className="p-0">
            <div className="hidden border-b border-black pb-2 text-center print:block">
              <p className="text-base font-bold">
                {institution.nameBn || institution.name}
              </p>
              <p className="text-xs font-semibold">
                {activeExam.name} ({num(activeExam.academicYear)}) —{" "}
                {selectedClassName}
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border/70 bg-surface/60 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">{t("Merit")}</th>
                    <th className="px-4 py-3 font-medium">{t("Roll")}</th>
                    <th className="px-4 py-3 font-medium">{t("Student name")}</th>
                    <th className="px-4 py-3 font-medium">{t("Total Marks")}</th>
                    <th className="px-4 py-3 font-medium">{t("GPA")}</th>
                    <th className="px-4 py-3 font-medium">{t("Grade")}</th>
                    <th className="px-4 py-3 font-medium">{t("Status")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {meritOrdered.map((s) => (
                    <tr key={s.enrollmentId} className="hover:bg-surface/40">
                      <td className="px-4 py-3 font-bold tabular-nums">
                        {s.meritPosition != null ? num(s.meritPosition) : "—"}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {num(s.rollNumber)}
                        {s.section ? ` (${s.section})` : ""}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium">{s.name}</p>
                        {s.nameBn ? (
                          <p className="font-bengali text-xs text-muted-foreground">
                            {s.nameBn}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {num(s.totalObtained)} / {num(s.totalFullMarks)} (
                        {num(s.percentage)}%)
                      </td>
                      <td className="px-4 py-3 font-semibold tabular-nums">
                        {num(s.gpa.toFixed(2))}
                      </td>
                      <td className="px-4 py-3 font-semibold">{s.grade}</td>
                      <td className="px-4 py-3">
                        <Badge variant={s.passed ? "success" : "danger"}>
                          {s.passed ? t("Passed") : t("Failed")}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ) : cardLayout === "2-landscape" ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 print:grid-cols-2 print:gap-3">
          {summaries.map((s) => (
            <div key={s.enrollmentId} className="break-inside-avoid">
              <TranscriptCard
                institution={institution}
                exam={activeExam}
                classNameLabel={classLabelForCard}
                summary={s}
                studentExtra={studentExtras[s.studentId]}
                highestBySubject={highestBySubject}
                gpaScale={activeExam.gpaScale}
                lang={cardLang}
                compact
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 print:max-w-none print:gap-0">
          {summaries.map((s) => (
            <div key={s.enrollmentId} className="break-after-page">
              <TranscriptCard
                institution={institution}
                exam={activeExam}
                classNameLabel={classLabelForCard}
                summary={s}
                studentExtra={studentExtras[s.studentId]}
                highestBySubject={highestBySubject}
                gpaScale={activeExam.gpaScale}
                lang={cardLang}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
