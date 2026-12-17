"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { useLocale, useT } from "@/i18n/client";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import type { StudentResultSummary } from "@/lib/results";

const SELECT_CLASS =
  "h-10 rounded-xl border border-border/70 bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/25";

export function ResultsWorkspace({
  institution,
  exam,
  classes,
  selectedClassId,
  selectedClassName,
  selectedEnrollmentId,
  summaries,
}: {
  institution: {
    name: string;
    nameBn: string | null;
    address: string | null;
    principalName: string | null;
  };
  exam: {
    id: string;
    name: string;
    nameBn: string | null;
    academicYear: string;
    countsForResult: boolean;
    resultsLocked: boolean;
  };
  classes: { id: string; name: string; nameBn: string }[];
  selectedClassId: string;
  selectedClassName: string;
  selectedEnrollmentId: string;
  summaries: StudentResultSummary[];
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [view, setView] = React.useState<"cards" | "merit">(
    selectedEnrollmentId ? "cards" : "merit",
  );
  const [sectionFilter, setSectionFilter] = React.useState("");
  const num = React.useCallback(
    (value: string | number) =>
      locale === "bn" ? toBengaliDigits(value) : String(value),
    [locale],
  );

  const sections = React.useMemo(
    () =>
      Array.from(
        new Set(summaries.map((s) => s.section).filter(Boolean)),
      ).sort(),
    [summaries],
  );

  const visible = React.useMemo(() => {
    let list = sectionFilter
      ? summaries.filter((s) => s.section === sectionFilter)
      : summaries;
    if (selectedEnrollmentId) {
      list = list.filter((s) => s.enrollmentId === selectedEnrollmentId);
    }
    return list;
  }, [summaries, sectionFilter, selectedEnrollmentId]);

  const meritOrdered = React.useMemo(() => {
    return [...visible].sort((a, b) => {
      if (a.passed !== b.passed) return a.passed ? -1 : 1;
      if (a.meritPosition != null && b.meritPosition != null) {
        return a.meritPosition - b.meritPosition;
      }
      if (b.totalObtained !== a.totalObtained) {
        return b.totalObtained - a.totalObtained;
      }
      return a.rollNumber - b.rollNumber;
    });
  }, [visible]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 print:hidden">
        <Link
          href={`/exams/${exam.id}`}
          className="flex w-fit items-center gap-2 text-sm text-muted-foreground transition hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {exam.name}
        </Link>

        <PageHeader
          title={t("Result cards")}
          description={`${exam.name} · ${exam.academicYear}`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                disabled={visible.length === 0}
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
                disabled={visible.length === 0}
              >
                <a
                  href={`/api/exams/${exam.id}/pdf?kind=results&classId=${encodeURIComponent(selectedClassId)}&section=${encodeURIComponent(sectionFilter)}&view=${view}&enrollmentId=${encodeURIComponent(selectedEnrollmentId)}`}
                >
                  <Download />
                  {t("Export PDF")}
                </a>
              </Button>
            </div>
          }
        />

        {!exam.countsForResult ? (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            {t("This exam does not count toward results.")}
          </div>
        ) : null}

        <Card className="p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex h-10 items-center rounded-full bg-surface p-1">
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

            <select
              aria-label={t("Class")}
              value={selectedClassId}
              onChange={(e) =>
                router.push(
                  `/exams/${exam.id}/results?classId=${e.target.value}`,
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

            {sections.length > 0 ? (
              <select
                aria-label={t("Section")}
                value={sectionFilter}
                onChange={(e) => setSectionFilter(e.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">{t("All sections")}</option>
                {sections.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        </Card>
      </div>

      {visible.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground print:hidden">
          {t("No active students in the source class.")}
        </p>
      ) : view === "merit" ? (
        <Card className="print:border-0 print:shadow-none">
          <CardContent className="p-0">
            <div className="hidden border-b border-black pb-2 text-center print:block">
              <p className="text-base font-bold">
                {institution.nameBn || institution.name}
              </p>
              <p className="text-xs font-semibold">
                {exam.name} ({exam.academicYear}) — {selectedClassName}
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
                        {num(s.totalObtained)} / {num(s.totalFullMarks)} ({num(s.percentage)}%)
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
      ) : (
        <div className="flex flex-col gap-6 print:gap-0">
          {visible.map((s) => (
            <div
              key={s.enrollmentId}
              className="break-after-page rounded-2xl border-2 border-foreground/80 bg-white p-6 text-black print:rounded-none print:border print:border-black"
            >
              <div className="border-b-2 border-black pb-3 text-center">
                <h2 className="text-lg font-bold">
                  {institution.nameBn || institution.name}
                </h2>
                {institution.address ? (
                  <p className="text-xs text-neutral-700">
                    {institution.address}
                  </p>
                ) : null}
                <p className="mt-1 text-sm font-semibold">
                  {exam.name} ({num(exam.academicYear)})
                </p>
                <p className="mt-1 inline-block border border-black px-3 py-0.5 text-xs font-bold uppercase tracking-wider">
                  {t("Academic Transcript / Result Card")}
                </p>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs sm:grid-cols-3">
                <p>
                  <span className="font-semibold">{t("Student name")}:</span>{" "}
                  {s.nameBn || s.name}
                </p>
                <p>
                  <span className="font-semibold">{t("Class")}:</span>{" "}
                  {selectedClassName}
                  {s.section ? ` (${s.section})` : ""}
                </p>
                <p>
                  <span className="font-semibold">{t("Roll number")}:</span>{" "}
                  <span className="font-bold">{num(s.rollNumber)}</span>
                </p>
                <p>
                  <span className="font-semibold">{t("Student ID")}:</span>{" "}
                  {num(s.studentCode)}
                </p>
                <p>
                  <span className="font-semibold">{t("Merit Position")}:</span>{" "}
                  <span className="font-bold">
                    {s.meritPosition != null ? num(s.meritPosition) : "—"}
                  </span>
                </p>
                <p>
                  <span className="font-semibold">{t("Status")}:</span>{" "}
                  <span className="font-bold">
                    {s.passed ? t("Passed") : t("Failed")}
                  </span>
                </p>
              </div>

              <table className="mt-4 w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-neutral-100">
                    <th className="border border-black px-2 py-1.5 text-left">
                      {t("Subject")}
                    </th>
                    <th className="border border-black px-2 py-1.5 text-center">
                      {t("Full marks")}
                    </th>
                    <th className="border border-black px-2 py-1.5 text-center">
                      {t("CQ")}
                    </th>
                    <th className="border border-black px-2 py-1.5 text-center">
                      {t("MCQ marks")}
                    </th>
                    <th className="border border-black px-2 py-1.5 text-center">
                      {t("Practical")}
                    </th>
                    <th className="border border-black px-2 py-1.5 text-center">
                      {t("Obtained")}
                    </th>
                    <th className="border border-black px-2 py-1.5 text-center">
                      {t("Grade")}
                    </th>
                    <th className="border border-black px-2 py-1.5 text-center">
                      {t("GPA")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {s.subjects.map((sub) => (
                    <tr key={sub.subjectId}>
                      <td className="border border-black px-2 py-1">
                        {sub.subjectNameBn || sub.subjectName}
                        {sub.isOptional ? ` (${t("Optional")})` : ""}
                      </td>
                      <td className="border border-black px-2 py-1 text-center tabular-nums">
                        {num(sub.fullMarks)}
                      </td>
                      <td className="border border-black px-2 py-1 text-center tabular-nums">
                        {sub.cqMarks != null ? num(sub.cqMarks) : "—"}
                      </td>
                      <td className="border border-black px-2 py-1 text-center tabular-nums">
                        {sub.mcqMarks != null ? num(sub.mcqMarks) : "—"}
                      </td>
                      <td className="border border-black px-2 py-1 text-center tabular-nums">
                        {sub.practicalMarks != null ? num(sub.practicalMarks) : "—"}
                      </td>
                      <td className="border border-black px-2 py-1 text-center font-semibold tabular-nums">
                        {sub.isAbsent ? t("Absent") : num(sub.obtainedMarks)}
                      </td>
                      <td className="border border-black px-2 py-1 text-center font-semibold">
                        {sub.grade}
                      </td>
                      <td className="border border-black px-2 py-1 text-center tabular-nums">
                        {num(sub.gpa.toFixed(2))}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-neutral-50 font-bold">
                    <td className="border border-black px-2 py-1.5">
                      {t("Total Marks")}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-center tabular-nums">
                      {num(s.totalFullMarks)}
                    </td>
                    <td colSpan={3} className="border border-black px-2 py-1.5" />
                    <td className="border border-black px-2 py-1.5 text-center tabular-nums">
                      {num(s.totalObtained)}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-center">
                      {s.grade}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-center tabular-nums">
                      {num(s.gpa.toFixed(2))}
                    </td>
                  </tr>
                </tbody>
              </table>

              <div className="mt-10 flex items-end justify-between text-xs">
                <div className="border-t border-black px-4 pt-1">
                  {t("Class Teacher")}
                </div>
                <div className="border-t border-black px-4 pt-1">
                  {t("Guardian Signature")}
                </div>
                <div className="border-t border-black px-4 pt-1">
                  {institution.principalName || t("Controller / Principal")}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
