"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Calendar, Loader2, Printer, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { useLocale, useT } from "@/i18n/client";
import { formatDateWithDay } from "@/i18n/format";
import { saveExamSlotRoutine } from "@/lib/result-actions";

type RoutineItem = {
  slotId: string;
  subjectId: string;
  subjectName: string;
  subjectNameBn: string;
  examDate: string;
  examTime: string;
};

type AdmitStudent = {
  enrollmentId: string;
  section: string;
  rollNumber: number;
  className: string;
  classNameBn: string;
  studentCode: string;
  name: string;
  nameBn: string | null;
  guardianName: string | null;
};

const SELECT_CLASS =
  "h-10 rounded-xl border border-border/70 bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/25";

export function AdmitCardsWorkspace({
  institution,
  exam,
  classes,
  selectedClassId,
  routine: initialRoutine,
  canManage,
  students,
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
  };
  classes: { id: string; name: string; nameBn: string }[];
  selectedClassId: string;
  routine: RoutineItem[];
  canManage: boolean;
  students: AdmitStudent[];
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const [sectionFilter, setSectionFilter] = React.useState("");
  const [perPage, setPerPage] = React.useState<2 | 4>(2);
  const [showRoutine, setShowRoutine] = React.useState(false);
  const [routine, setRoutine] = React.useState<RoutineItem[]>(initialRoutine);
  const [savingRoutine, setSavingRoutine] = React.useState(false);

  React.useEffect(() => {
    setRoutine(initialRoutine);
  }, [initialRoutine]);

  const sections = React.useMemo(
    () =>
      Array.from(new Set(students.map((s) => s.section).filter(Boolean))).sort(),
    [students],
  );

  const visibleStudents = React.useMemo(
    () =>
      sectionFilter
        ? students.filter((s) => s.section === sectionFilter)
        : students,
    [students, sectionFilter],
  );

  const datedRoutine = routine.filter((r) => r.examDate || r.examTime);

  async function handleSaveRoutine() {
    setSavingRoutine(true);
    try {
      const res = await saveExamSlotRoutine({
        examId: exam.id,
        entries: routine.map((r) => ({
          slotId: r.slotId,
          examDate: r.examDate,
          examTime: r.examTime,
        })),
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(t("Saved"));
      setShowRoutine(false);
      router.refresh();
    } finally {
      setSavingRoutine(false);
    }
  }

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
          title={t("Admit cards")}
          description={`${exam.name} · ${exam.academicYear}`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {canManage ? (
                <Button
                  variant="outline"
                  onClick={() => setShowRoutine((v) => !v)}
                >
                  <Calendar />
                  {t("Exam routine")}
                </Button>
              ) : null}
              <Button
                variant="brand"
                disabled={visibleStudents.length === 0}
                onClick={() => window.print()}
              >
                <Printer />
                {t("Print admit cards")}
              </Button>
            </div>
          }
        />

        <Card className="p-4">
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label={t("Class")}
              value={selectedClassId}
              onChange={(e) =>
                router.push(
                  `/exams/${exam.id}/admit-cards?classId=${e.target.value}`,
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

            <select
              aria-label={t("Cards per page")}
              value={String(perPage)}
              onChange={(e) => setPerPage(Number(e.target.value) as 2 | 4)}
              className={SELECT_CLASS}
            >
              <option value="2">{t("2 per page")}</option>
              <option value="4">{t("4 per page")}</option>
            </select>
          </div>
        </Card>

        {showRoutine ? (
          <Card className="p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{t("Exam routine")}</h3>
              <Button
                size="sm"
                variant="brand"
                disabled={savingRoutine}
                onClick={handleSaveRoutine}
              >
                {savingRoutine ? <Loader2 className="animate-spin" /> : <Save />}
                {t("Save")}
              </Button>
            </div>
            <div className="grid gap-2">
              {routine.map((item) => (
                <div
                  key={item.slotId}
                  className="grid items-center gap-2 sm:grid-cols-[1fr_160px_140px]"
                >
                  <span className="text-sm font-medium">
                    <span className="font-bengali">{item.subjectNameBn}</span> ·{" "}
                    {item.subjectName}
                  </span>
                  <Input
                    type="date"
                    value={item.examDate}
                    onChange={(e) =>
                      setRoutine((prev) =>
                        prev.map((r) =>
                          r.slotId === item.slotId
                            ? { ...r, examDate: e.target.value }
                            : r,
                        ),
                      )
                    }
                    className="h-9"
                  />
                  <Input
                    placeholder="10:00 AM"
                    value={item.examTime}
                    onChange={(e) =>
                      setRoutine((prev) =>
                        prev.map((r) =>
                          r.slotId === item.slotId
                            ? { ...r, examTime: e.target.value }
                            : r,
                        ),
                      )
                    }
                    className="h-9"
                  />
                </div>
              ))}
            </div>
          </Card>
        ) : null}
      </div>

      {visibleStudents.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground print:hidden">
          {t("No active students in the source class.")}
        </p>
      ) : (
        <div
          className={`grid gap-4 print:gap-3 ${
            perPage === 4 ? "sm:grid-cols-2 print:grid-cols-2" : "grid-cols-1"
          }`}
        >
          {visibleStudents.map((student) => (
            <div
              key={student.enrollmentId}
              className="break-inside-avoid rounded-2xl border-2 border-foreground/80 bg-white p-4 text-black print:rounded-none print:border print:border-black"
            >
              <div className="border-b border-black/30 pb-2 text-center">
                <p className="text-base font-bold">
                  {institution.nameBn || institution.name}
                </p>
                {institution.address ? (
                  <p className="text-[11px] text-neutral-700">
                    {institution.address}
                  </p>
                ) : null}
                <p className="mt-1 inline-block rounded border border-black px-3 py-0.5 text-xs font-bold uppercase tracking-wide">
                  {t("Admit Card")} — {exam.name} ({exam.academicYear})
                </p>
              </div>

              <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                <p>
                  <span className="font-semibold">{t("Student name")}:</span>{" "}
                  {student.nameBn || student.name}
                </p>
                <p>
                  <span className="font-semibold">{t("Roll number")}:</span>{" "}
                  <span className="font-bold">{student.rollNumber}</span>
                </p>
                <p>
                  <span className="font-semibold">{t("Class")}:</span>{" "}
                  {student.classNameBn || student.className}
                  {student.section ? ` (${student.section})` : ""}
                </p>
                <p>
                  <span className="font-semibold">{t("Student ID")}:</span>{" "}
                  {student.studentCode}
                </p>
                {student.guardianName ? (
                  <p className="col-span-2">
                    <span className="font-semibold">{t("Guardian")}:</span>{" "}
                    {student.guardianName}
                  </p>
                ) : null}
              </div>

              {datedRoutine.length > 0 ? (
                <table className="mt-2.5 w-full border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-neutral-100">
                      <th className="border border-black/40 px-2 py-0.5 text-left">
                        {t("Subject")}
                      </th>
                      <th className="border border-black/40 px-2 py-0.5 text-left">
                        {t("Date")}
                      </th>
                      <th className="border border-black/40 px-2 py-0.5 text-left">
                        Time
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {datedRoutine.map((r) => (
                      <tr key={r.slotId}>
                        <td className="border border-black/40 px-2 py-0.5">
                          {r.subjectNameBn || r.subjectName}
                        </td>
                        <td className="border border-black/40 px-2 py-0.5">
                          {r.examDate
                            ? formatDateWithDay(locale, `${r.examDate}T00:00:00.000Z`)
                            : "—"}
                        </td>
                        <td className="border border-black/40 px-2 py-0.5">
                          {r.examTime || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}

              <div className="mt-6 flex items-end justify-between text-[11px]">
                <div className="border-t border-black px-3 pt-0.5">
                  {t("Class Teacher")}
                </div>
                <div className="border-t border-black px-3 pt-0.5">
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
