"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Calendar, Download, Loader2, Printer, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { useT } from "@/i18n/client";
import { formatDateWithDay } from "@/i18n/format";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import { saveExamSlotRoutine } from "@/lib/result-actions";

const ADMIT_LABELS = {
  bn: {
    admitCard: "প্রবেশপত্র",
    studentName: "শিক্ষার্থীর নাম",
    rollNumber: "রোল নম্বর",
    className: "শ্রেণি",
    subject: "বিষয়",
    date: "তারিখ",
    time: "সময়",
    classTeacher: "শ্রেণি শিক্ষক",
    principal: "অধ্যক্ষ / প্রধান শিক্ষক",
  },
  en: {
    admitCard: "Admit Card",
    studentName: "Student name",
    rollNumber: "Roll number",
    className: "Class",
    subject: "Subject",
    date: "Date",
    time: "Time",
    classTeacher: "Class Teacher",
    principal: "Controller / Principal",
  },
} as const;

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
    logoUrl: string | null;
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
  const router = useRouter();
  const [admitLang, setAdmitLang] = React.useState<"bn" | "en">("bn");
  const [sectionFilter, setSectionFilter] = React.useState("");
  const [showRoutine, setShowRoutine] = React.useState(false);
  const [routine, setRoutine] = React.useState<RoutineItem[]>(initialRoutine);
  const [savingRoutine, setSavingRoutine] = React.useState(false);
  const num = React.useCallback(
    (value: string | number) =>
      admitLang === "bn" ? toBengaliDigits(value) : String(value),
    [admitLang],
  );
  const labels = ADMIT_LABELS[admitLang];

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
                variant="outline"
                disabled={visibleStudents.length === 0}
                onClick={() => window.print()}
              >
                <Printer />
                {t("Print admit cards")}
              </Button>
              <Button
                asChild
                variant="brand"
                disabled={visibleStudents.length === 0}
              >
                <a
                  href={`/api/exams/${exam.id}/pdf?kind=admit-cards&classId=${encodeURIComponent(selectedClassId)}&section=${encodeURIComponent(sectionFilter)}&lang=${admitLang}`}
                >
                  <Download />
                  {t("Export PDF")}
                </a>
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

            <div className="ml-auto inline-flex h-10 items-center rounded-full bg-surface p-1">
              <button
                type="button"
                onClick={() => setAdmitLang("bn")}
                className={`font-bengali rounded-full px-4 py-1.5 text-xs font-medium transition ${
                  admitLang === "bn"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                বাংলা
              </button>
              <button
                type="button"
                onClick={() => setAdmitLang("en")}
                className={`rounded-full px-4 py-1.5 text-xs font-medium transition ${
                  admitLang === "en"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                English
              </button>
            </div>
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
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 print:grid-cols-2 print:gap-3">
          {visibleStudents.map((student) => (
            <div
              key={student.enrollmentId}
              className="relative break-inside-avoid overflow-hidden rounded-2xl border-2 border-foreground/80 bg-white p-4 text-black print:rounded-none print:border print:border-black"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden p-6"
              >
                {institution.logoUrl ? (
                  <img
                    src={institution.logoUrl}
                    alt=""
                    className="max-h-28 max-w-28 object-contain opacity-10"
                  />
                ) : (
                  <span className="font-bengali -rotate-12 text-center text-xl font-bold text-black/10 select-none">
                    {admitLang === "bn"
                      ? institution.nameBn || institution.name
                      : institution.name}
                  </span>
                )}
              </div>

              <div className="relative z-10">
                <div className="border-b border-black/30 pb-2 text-center">
                  <p className="text-base font-bold">
                    {admitLang === "bn"
                      ? institution.nameBn || institution.name
                      : institution.name}
                  </p>
                  {institution.address ? (
                    <p className="text-[11px] text-neutral-700">
                      {institution.address}
                    </p>
                  ) : null}
                  <p className="mt-1 inline-block rounded border border-black px-3 py-0.5 text-xs font-bold uppercase tracking-wide">
                    {labels.admitCard} —{" "}
                    {admitLang === "bn" ? exam.nameBn || exam.name : exam.name} (
                    {num(exam.academicYear)})
                  </p>
                </div>

                <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                  <p className="col-span-2">
                    <span className="font-semibold">{labels.studentName}:</span>{" "}
                    {admitLang === "bn"
                      ? student.nameBn || student.name
                      : student.name}
                  </p>
                  <p>
                    <span className="font-semibold">{labels.className}:</span>{" "}
                    {admitLang === "bn"
                      ? student.classNameBn || student.className
                      : student.className}
                    {student.section ? ` (${student.section})` : ""}
                  </p>
                  <p>
                    <span className="font-semibold">{labels.rollNumber}:</span>{" "}
                    <span className="font-bold">{num(student.rollNumber)}</span>
                  </p>
                </div>

                {datedRoutine.length > 0 ? (
                  <table className="mt-2.5 w-full border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-neutral-100/80">
                        <th className="border border-black/40 px-2 py-0.5 text-left">
                          {labels.subject}
                        </th>
                        <th className="border border-black/40 px-2 py-0.5 text-left">
                          {labels.date}
                        </th>
                        <th className="border border-black/40 px-2 py-0.5 text-left">
                          {labels.time}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {datedRoutine.map((r) => (
                        <tr key={r.slotId}>
                          <td className="border border-black/40 px-2 py-0.5">
                            {admitLang === "bn"
                              ? r.subjectNameBn || r.subjectName
                              : r.subjectName}
                          </td>
                          <td className="border border-black/40 px-2 py-0.5">
                            {r.examDate
                              ? num(
                                  formatDateWithDay(
                                    admitLang,
                                    `${r.examDate}T00:00:00.000Z`,
                                  ),
                                )
                              : "—"}
                          </td>
                          <td className="border border-black/40 px-2 py-0.5">
                            {r.examTime ? num(r.examTime) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}

                <div className="mt-6 flex items-end justify-between text-[11px]">
                  <div className="border-t border-black px-3 pt-0.5">
                    {labels.classTeacher}
                  </div>
                  <div className="border-t border-black px-3 pt-0.5">
                    {institution.principalName || labels.principal}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
