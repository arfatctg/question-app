import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import {
  computeClassResults,
  parseGpaScale,
  type MarkInput,
} from "@/lib/results";
import { ResultCardLocked } from "@/components/institution/result-card-locked";
import { hasResultCardAccess } from "@/lib/result-card-access";
import { can, requireTenant } from "@/lib/tenant";
import { ResultsWorkspace } from "./results-workspace";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Result cards") };
}

export default async function ExamResultsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.resultView) && !can(tenant, PERMISSIONS.examView)) {
    redirect("/home?denied=1");
  }
  if (!(await hasResultCardAccess(tenant.institution.id))) {
    return <ResultCardLocked />;
  }

  const { id } = await params;
  const query = await searchParams;

  const [institution, exam] = await Promise.all([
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
    db.exam.findFirst({
      where: {
        id,
        institutionId: tenant.institution.id,
        deletedAt: null,
      },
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
          orderBy: [{ class: { level: "asc" } }, { subject: { name: "asc" } }],
          select: {
            classId: true,
            class: { select: { id: true, name: true, nameBn: true, level: true } },
          },
        },
      },
    }),
  ]);
  if (!exam || !institution) notFound();

  const academicYear = exam.academicYear || String(new Date().getFullYear());
  const classesMap = new Map<
    string,
    { id: string; name: string; nameBn: string; level: number }
  >();
  for (const s of exam.slots) {
    classesMap.set(s.class.id, s.class);
  }
  const classes = Array.from(classesMap.values()).sort((a, b) => a.level - b.level);
  const selectedClassId =
    typeof query.classId === "string" && classesMap.has(query.classId)
      ? query.classId
      : classes[0]?.id ?? "";

  const selectedEnrollmentId =
    typeof query.enrollmentId === "string" ? query.enrollmentId.trim() : "";

  const enrollments = selectedClassId
    ? await db.studentEnrollment.findMany({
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
          class: { select: { name: true, nameBn: true } },
          student: {
            select: {
              id: true,
              studentCode: true,
              name: true,
              nameBn: true,
              guardianName: true,
              fatherName: true,
              motherName: true,
            },
          },
          marks: {
            where: { examId: exam.id },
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
      })
    : [];

  const summaries = computeClassResults(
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
      separatePass: exam.separatePass,
      passMarkPercent: exam.passMarkPercent,
      gpaScale: parseGpaScale(exam.gpaScale),
    },
  );

  const activeClass = classesMap.get(selectedClassId) ?? null;
  const studentExtras = Object.fromEntries(
    enrollments.map((e) => [
      e.student.id,
      {
        fatherName: e.student.fatherName,
        motherName: e.student.motherName,
      },
    ]),
  );

  return (
    <ResultsWorkspace
      institution={
        institution ?? {
          name: tenant.institution.name,
          nameBn: null,
          address: null,
          principalName: null,
          logoUrl: null,
        }
      }
      exam={{
        id: exam.id,
        name: exam.name,
        nameBn: exam.nameBn,
        academicYear,
        countsForResult: exam.countsForResult,
        resultsLocked: exam.resultsLocked,
        gpaScale: parseGpaScale(exam.gpaScale),
      }}
      classes={classes}
      selectedClassId={selectedClassId}
      selectedClassName={activeClass?.nameBn || activeClass?.name || ""}
      selectedEnrollmentId={selectedEnrollmentId}
      summaries={summaries}
      studentExtras={studentExtras}
    />
  );
}
