import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { filterClassesByEnabledLevels } from "@/lib/institution-types";
import { PERMISSIONS } from "@/lib/permissions";
import {
  computeClassResults,
  parseGpaScale,
  type MarkInput,
} from "@/lib/results";
import { ResultCardLocked } from "@/components/institution/result-card-locked";
import { hasResultCardAccess } from "@/lib/result-card-access";
import { can, requireTenant } from "@/lib/tenant";
import { ResultsDirectory } from "./results-directory";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Results") };
}

export default async function ResultsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.resultView) && !can(tenant, PERMISSIONS.examView)) {
    redirect("/home?denied=1");
  }
  if (!(await hasResultCardAccess(tenant.institution.id))) {
    return <ResultCardLocked />;
  }

  const query = await searchParams;

  const [institution, rawClasses, exams] = await Promise.all([
    db.institution.findUnique({
      where: { id: tenant.institution.id },
      select: {
        name: true,
        nameBn: true,
        address: true,
        principalName: true,
        logoUrl: true,
      },
    }),
    db.class.findMany({
      where: { isActive: true },
      orderBy: { level: "asc" },
      select: { id: true, name: true, nameBn: true, level: true },
    }),
    db.exam.findMany({
      where: { institutionId: tenant.institution.id, deletedAt: null },
      orderBy: [{ academicYear: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        name: true,
        nameBn: true,
        academicYear: true,
        countsForResult: true,
        separatePass: true,
        passMarkPercent: true,
        gpaScale: true,
        resultsLocked: true,
        slots: {
          select: { classId: true },
        },
      },
    }),
  ]);

  const classes = filterClassesByEnabledLevels(
    rawClasses,
    tenant.institution.enabledClassLevels,
  );

  const currentYear = String(new Date().getFullYear());
  const years = Array.from(
    new Set(
      exams.map((ex) => ex.academicYear || currentYear),
    ),
  ).sort((a, b) => b.localeCompare(a));
  if (years.length === 0) years.push(currentYear);

  const selectedYear =
    typeof query.year === "string" && years.includes(query.year)
      ? query.year
      : years[0];

  const selectedClassId =
    typeof query.classId === "string" && classes.some((c) => c.id === query.classId)
      ? query.classId
      : classes[0]?.id ?? "";

  const examsForClass = exams.filter(
    (ex) =>
      (ex.academicYear || currentYear) === selectedYear &&
      ex.slots.some((s) => s.classId === selectedClassId),
  );

  const selectedExamId =
    typeof query.examId === "string" &&
    examsForClass.some((ex) => ex.id === query.examId)
      ? query.examId
      : examsForClass[0]?.id ?? "";

  const activeExam =
    examsForClass.find((ex) => ex.id === selectedExamId) ?? null;
  const activeClass =
    classes.find((c) => c.id === selectedClassId) ?? null;

  let summaries: ReturnType<typeof computeClassResults> = [];
  const studentExtras: Record<
    string,
    { fatherName?: string | null; motherName?: string | null }
  > = {};
  if (activeExam && selectedClassId) {
    const academicYear =
      activeExam.academicYear || String(new Date().getFullYear());
    const enrollments = await db.studentEnrollment.findMany({
      where: {
        institutionId: tenant.institution.id,
        academicYear,
        classId: selectedClassId,
        student: { deletedAt: null },
      },
      orderBy: [{ section: "asc" }, { rollNumber: "asc" }],
      select: {
        id: true,
        section: true,
        rollNumber: true,
        student: {
          select: {
            id: true,
            studentCode: true,
            name: true,
            nameBn: true,
            fatherName: true,
            motherName: true,
          },
        },
        marks: {
          where: { examId: activeExam.id },
          orderBy: { subject: { name: "asc" } },
          select: {
            subjectId: true,
            cqMarks: true,
            mcqMarks: true,
            practicalMarks: true,
            cqFullMarks: true,
            mcqFullMarks: true,
            obtainedMarks: true,
            fullMarks: true,
            isOptional: true,
            isAbsent: true,
            subject: { select: { name: true, nameBn: true } },
          },
        },
      },
    });

    for (const e of enrollments) {
      studentExtras[e.student.id] = {
        fatherName: e.student.fatherName,
        motherName: e.student.motherName,
      };
    }

    summaries = computeClassResults(
      enrollments.map((e) => {
        const marks: MarkInput[] = e.marks.map((m) => ({
          subjectId: m.subjectId,
          subjectName: m.subject.name,
          subjectNameBn: m.subject.nameBn,
          cqMarks: m.cqMarks,
          mcqMarks: m.mcqMarks,
          practicalMarks: m.practicalMarks,
          cqFullMarks: m.cqFullMarks,
          mcqFullMarks: m.mcqFullMarks,
          obtainedMarks: m.obtainedMarks,
          fullMarks: m.fullMarks,
          isOptional: m.isOptional,
          isAbsent: m.isAbsent,
        }));
        return {
          enrollmentId: e.id,
          studentId: e.student.id,
          studentCode: e.student.studentCode,
          name: e.student.name,
          nameBn: e.student.nameBn,
          section: e.section,
          rollNumber: e.rollNumber,
          marks,
        };
      }),
      {
        separatePass: activeExam.separatePass,
        passMarkPercent: activeExam.passMarkPercent,
        gpaScale: parseGpaScale(activeExam.gpaScale),
      },
    );
  }

  return (
    <ResultsDirectory
      institution={
        institution ?? {
          name: tenant.institution.name,
          nameBn: null,
          address: null,
          principalName: null,
        }
      }
      classes={classes}
      years={years}
      selectedYear={selectedYear}
      exams={examsForClass.map((ex) => ({
        id: ex.id,
        name: ex.name,
        academicYear: ex.academicYear || String(new Date().getFullYear()),
        countsForResult: ex.countsForResult,
      }))}
      selectedClassId={selectedClassId}
      selectedClassName={activeClass?.nameBn || activeClass?.name || ""}
      selectedExamId={selectedExamId}
      activeExam={
        activeExam
          ? {
              id: activeExam.id,
              name: activeExam.name,
              nameBn: activeExam.nameBn,
              academicYear:
                activeExam.academicYear || String(new Date().getFullYear()),
              countsForResult: activeExam.countsForResult,
              gpaScale: parseGpaScale(activeExam.gpaScale),
            }
          : null
      }
      summaries={summaries}
      studentExtras={studentExtras}
    />
  );
}
