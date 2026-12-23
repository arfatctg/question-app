"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Calendar, Download, Loader2, Printer, Save } from "lucide-react";
import { toast } from "sonner";
import { BackLink } from "@/components/ui/back-link";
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
    photo: "ছবি",
    studentName: "শিক্ষার্থীর নাম",
    fatherName: "পিতার নাম",
    className: "শ্রেণি",
    section: "শাখা",
    rollNumber: "রোল",
    studentId: "আইডি",
    examSubjects: "পরীক্ষার বিষয়",
    countUnit: "টি",
    instructionsTitle: "পরীক্ষার্থীর জন্য নির্দেশনা",
    instructions: [
      "পরীক্ষা শুরুর অন্তত ১৫ মিনিট আগে হলে আসতে হবে।",
      "প্রতিটি পরীক্ষায় এই প্রবেশপত্র সাথে আনতে হবে।",
      "মোবাইল ফোন বা কোনো লেখা কাগজ সাথে আনা যাবে না।",
      "অসদুপায় অবলম্বন করলে পরীক্ষা বাতিল হবে।",
    ],
    classTeacher: "শ্রেণি শিক্ষক",
    principal: "প্রতিষ্ঠান প্রধান",
  },
  en: {
    admitCard: "Admit Card",
    photo: "Photo",
    studentName: "Student Name",
    fatherName: "Father's Name",
    className: "Class",
    section: "Section",
    rollNumber: "Roll",
    studentId: "ID",
    examSubjects: "Exam Subjects",
    countUnit: "",
    instructionsTitle: "Instructions for Examinee",
    instructions: [
      "Arrive at the exam hall at least 15 minutes before start.",
      "Bring this admit card to every examination.",
      "Mobile phones or written papers are strictly prohibited.",
      "Any unfair means will result in cancellation of the exam.",
    ],
    classTeacher: "Class Teacher",
    principal: "Head of Institution",
  },
} as const;

type RoutineItem = {
  slotId: string;
  subjectId: string;
  subjectName: string;
  subjectNameBn: string;
  subjectCode: string | null;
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
  fatherName: string | null;
  guardianName: string | null;
  photoUrl: string | null;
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
  const [admitLayout, setAdmitLayout] = React.useState<
    "1-portrait" | "2-landscape"
  >("2-landscape");
  const [showPhoto, setShowPhoto] = React.useState(true);
  const [showSubjects, setShowSubjects] = React.useState(true);
  const [showCode, setShowCode] = React.useState(true);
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

  const orderedRoutine = React.useMemo(() => {
    const hasDates = routine.some((r) => Boolean(r.examDate || r.examTime));
    if (!hasDates) return routine;
    return [...routine].sort((a, b) => {
      if (a.examDate && !b.examDate) return -1;
      if (!a.examDate && b.examDate) return 1;
      if (a.examDate !== b.examDate) {
        return a.examDate.localeCompare(b.examDate);
      }
      if (a.examTime && !b.examTime) return -1;
      if (!a.examTime && b.examTime) return 1;
      return (a.examTime || "").localeCompare(b.examTime || "");
    });
  }, [routine]);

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
        <BackLink href={`/exams/${exam.id}`}>{exam.name}</BackLink>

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
                  href={`/api/exams/${exam.id}/pdf?kind=admit-cards&classId=${encodeURIComponent(selectedClassId)}&section=${encodeURIComponent(sectionFilter)}&lang=${admitLang}&showPhoto=${showPhoto ? "1" : "0"}&showSubjects=${showSubjects ? "1" : "0"}&showCode=${showCode ? "1" : "0"}&layout=${admitLayout}`}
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

            <label className="ml-auto inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-border/70 bg-background px-3.5 text-xs font-medium select-none">
              <input
                type="checkbox"
                checked={showSubjects}
                onChange={(e) => setShowSubjects(e.target.checked)}
                className="accent-foreground"
              />
              {t("Show subjects")}
            </label>

            <label
              className={`inline-flex h-10 items-center gap-2 rounded-full border border-border/70 bg-background px-3.5 text-xs font-medium select-none ${
                showSubjects ? "cursor-pointer" : "cursor-not-allowed opacity-50"
              }`}
            >
              <input
                type="checkbox"
                checked={showCode}
                disabled={!showSubjects}
                onChange={(e) => setShowCode(e.target.checked)}
                className="accent-foreground"
              />
              {t("Show subject code")}
            </label>

            <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-border/70 bg-background px-3.5 text-xs font-medium select-none">
              <input
                type="checkbox"
                checked={showPhoto}
                onChange={(e) => setShowPhoto(e.target.checked)}
                className="accent-foreground"
              />
              {t("Show photo")}
            </label>

            <div className="inline-flex h-10 items-center rounded-full bg-surface p-1">
              <button
                type="button"
                onClick={() => setAdmitLayout("1-portrait")}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  admitLayout === "1-portrait"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t("1 / sheet (Portrait)")}
              </button>
              <button
                type="button"
                onClick={() => setAdmitLayout("2-landscape")}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  admitLayout === "2-landscape"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t("2 / sheet (Landscape)")}
              </button>
            </div>

            <div className="inline-flex h-10 items-center rounded-full bg-surface p-1">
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
        <>
          <style>{`@media print { @page { size: A4 ${admitLayout === "2-landscape" ? "landscape" : "portrait"}; margin: ${admitLayout === "2-landscape" ? "7mm" : "8mm"}; } }`}</style>
          <div
            className={
              admitLayout === "2-landscape"
                ? "grid grid-cols-1 gap-4 sm:grid-cols-2 print:grid-cols-2 print:gap-3"
                : "mx-auto flex max-w-3xl flex-col gap-5 print:max-w-none print:gap-0"
            }
          >
            {visibleStudents.map((student) => {
              const compact = admitLayout === "2-landscape";
              const instName =
                admitLang === "bn"
                  ? institution.nameBn || institution.name
                  : institution.name;
              const examTitle =
                admitLang === "bn" ? exam.nameBn || exam.name : exam.name;
              const studentDisplayName =
                admitLang === "bn"
                  ? student.nameBn || student.name
                  : student.name;
              const classDisplayName =
                admitLang === "bn"
                  ? student.classNameBn || student.className
                  : student.className;
              const hasPhoto = Boolean(showPhoto && student.photoUrl);

              return (
                <div
                  key={student.enrollmentId}
                  className={`border-2 border-[#7b7d5e] bg-white p-1 text-black break-inside-avoid ${
                    admitLang === "bn" ? "font-bengali" : ""
                  } ${!compact ? "print:break-after-page" : ""}`}
                >
                  <div
                    className={`relative overflow-hidden border border-[#c9cbb4] ${
                      compact ? "p-3 text-[10.5px]" : "p-5 text-xs"
                    }`}
                  >
                    {/* Centered Watermark */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center opacity-[0.08]"
                    >
                      {institution.logoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={institution.logoUrl}
                          alt=""
                          className={`object-contain grayscale ${
                            compact ? "size-44" : "size-64"
                          }`}
                        />
                      ) : (
                        <span
                          className={`-rotate-12 text-center font-bold text-neutral-700 select-none ${
                            compact ? "text-3xl" : "text-5xl"
                          }`}
                        >
                          {instName}
                        </span>
                      )}
                    </div>

                    {/* Header: Logo on Left, Centered Text, Photo on Right */}
                    <div className="relative flex flex-col items-center pb-2.5 text-center">
                      {institution.logoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={institution.logoUrl}
                          alt=""
                          className={`absolute top-0 left-0 object-contain ${
                            compact ? "size-11" : "size-14"
                          }`}
                        />
                      ) : null}

                      {hasPhoto ? (
                        <div
                          className={`absolute top-0 right-0 flex items-center justify-center overflow-hidden rounded border border-neutral-300 bg-neutral-50 ${
                            compact ? "h-16 w-14" : "h-20 w-16"
                          }`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={student.photoUrl!}
                            alt={studentDisplayName}
                            className="h-full w-full object-cover"
                          />
                        </div>
                      ) : null}

                      <div
                        className={`text-center ${
                          institution.logoUrl || hasPhoto
                            ? compact
                              ? "px-14"
                              : "px-18"
                            : ""
                        }`}
                      >
                        <p
                          className={`font-bold leading-tight ${
                            compact ? "text-sm" : "text-lg"
                          }`}
                        >
                          {instName}
                        </p>
                        {institution.address ? (
                          <p
                            className={`text-neutral-600 ${
                              compact ? "text-[9px]" : "text-[11px]"
                            }`}
                          >
                            {institution.address}
                          </p>
                        ) : null}
                        <p
                          className={`mt-0.5 font-semibold text-neutral-800 ${
                            compact ? "text-[10.5px]" : "text-xs"
                          }`}
                        >
                          {examTitle} — {num(exam.academicYear)}
                        </p>
                      </div>

                      <span
                        className={`mt-2 inline-block rounded bg-[#1e293b] font-bold tracking-wide text-white ${
                          compact ? "px-5 py-0.5 text-[11px]" : "px-6 py-1 text-xs"
                        }`}
                      >
                        {labels.admitCard}
                      </span>
                    </div>

                    {/* Student Info Table */}
                    <table
                      className={`w-full border-collapse border border-neutral-300 ${
                        compact ? "text-[10px]" : "text-[11.5px]"
                      }`}
                    >
                      <tbody>
                        <tr>
                          <td className="w-[22%] border border-neutral-300 bg-neutral-50 px-2 py-1 font-medium text-neutral-600">
                            {labels.studentName}
                          </td>
                          <td
                            colSpan={3}
                            className="border border-neutral-300 px-2 py-1 font-semibold"
                          >
                            {studentDisplayName}
                          </td>
                        </tr>
                        <tr>
                          <td className="border border-neutral-300 bg-neutral-50 px-2 py-1 font-medium text-neutral-600">
                            {labels.fatherName}
                          </td>
                          <td
                            colSpan={3}
                            className="border border-neutral-300 px-2 py-1"
                          >
                            {student.fatherName || student.guardianName || "—"}
                          </td>
                        </tr>
                        <tr>
                          <td className="border border-neutral-300 bg-neutral-50 px-2 py-1 font-medium text-neutral-600">
                            {labels.className}
                          </td>
                          <td className="w-[33%] border border-neutral-300 px-2 py-1 font-medium">
                            {classDisplayName}
                          </td>
                          <td className="w-[18%] border border-neutral-300 bg-neutral-50 px-2 py-1 font-medium text-neutral-600">
                            {labels.section}
                          </td>
                          <td className="w-[27%] border border-neutral-300 px-2 py-1">
                            {student.section || "—"}
                          </td>
                        </tr>
                        <tr>
                          <td className="border border-neutral-300 bg-neutral-50 px-2 py-1 font-medium text-neutral-600">
                            {labels.rollNumber}
                          </td>
                          <td className="border border-neutral-300 px-2 py-1 font-bold tabular-nums">
                            {num(student.rollNumber)}
                          </td>
                          <td className="border border-neutral-300 bg-neutral-50 px-2 py-1 font-medium text-neutral-600">
                            {labels.studentId}
                          </td>
                          <td className="border border-neutral-300 px-2 py-1 font-mono font-medium">
                            {num(student.studentCode)}
                          </td>
                        </tr>
                      </tbody>
                    </table>

                    {/* Exam Subjects Box (Vertical Flow) */}
                    {showSubjects && orderedRoutine.length > 0 ? (
                      <div className="mt-2.5 rounded border border-neutral-300 px-2.5 py-2">
                        <p
                          className={`mb-1 font-bold text-neutral-800 ${
                            compact ? "text-[10px]" : "text-[11px]"
                          }`}
                        >
                          {labels.examSubjects} — {num(orderedRoutine.length)}
                          {labels.countUnit}
                        </p>
                        <div
                          className={
                            compact
                              ? "columns-2 gap-x-4 text-[9.5px] leading-snug"
                              : "columns-2 sm:columns-3 gap-x-5 text-[10.5px] leading-relaxed"
                          }
                        >
                          {orderedRoutine.map((r, idx) => {
                            const subName =
                              admitLang === "bn"
                                ? r.subjectNameBn || r.subjectName
                                : r.subjectName;
                            const dateStr = r.examDate
                              ? num(
                                  formatDateWithDay(
                                    admitLang,
                                    `${r.examDate}T00:00:00.000Z`,
                                  ),
                                )
                              : "";
                            const timeStr = r.examTime ? num(r.examTime) : "";
                            const dt = [dateStr, timeStr]
                              .filter(Boolean)
                              .join(", ");
                            return (
                              <div
                                key={r.slotId}
                                className="break-inside-avoid py-0.5"
                              >
                                <span className="font-medium">
                                  {num(idx + 1)}. {subName}
                                </span>
                                {showCode && r.subjectCode ? (
                                  <span className="ml-1 text-[8.5px] text-neutral-600">
                                    {num(r.subjectCode)}
                                  </span>
                                ) : null}
                                {dt ? (
                                  <span className="ml-1 text-[8.5px] text-neutral-600">
                                    ({dt})
                                  </span>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}

                    {/* Instructions */}
                    <div
                      className={`mt-2.5 leading-relaxed text-neutral-700 ${
                        compact ? "text-[9px]" : "text-[10.5px]"
                      }`}
                    >
                      <p className="font-bold text-neutral-900">
                        {labels.instructionsTitle}
                      </p>
                      <div className="mt-0.5 grid grid-cols-2 gap-x-4 gap-y-0.5">
                        {labels.instructions.map((inst, idx) => (
                          <div key={idx}>
                            {num(idx + 1)}. {inst}
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Signatures */}
                    <div
                      className={`flex items-end justify-between ${
                        compact ? "mt-7 text-[9.5px]" : "mt-10 text-[11px]"
                      }`}
                    >
                      <div className="border-t border-neutral-500 px-3 pt-0.5">
                        {labels.classTeacher}
                      </div>
                      <div className="border-t border-neutral-500 px-3 pt-0.5">
                        {institution.principalName || labels.principal}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
