import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { parseGpaScale } from "@/lib/results";
import { ResultCardLocked } from "@/components/institution/result-card-locked";
import { hasResultCardAccess } from "@/lib/result-card-access";
import { can, requireTenant } from "@/lib/tenant";
import { MarksEntryWorkspace } from "./marks-entry-workspace";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Bulk marks entry") };
}

export default async function ExamMarksPage({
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

  const exam = await db.exam.findFirst({
    where: {
      id,
      institutionId: tenant.institution.id,
      deletedAt: null,
    },
    select: {
      id: true,
      name: true,
      academicYear: true,
      countsForResult: true,
      separatePass: true,
      passMarkPercent: true,
      gpaScale: true,
      resultsLocked: true,
      slots: {
        orderBy: [{ class: { level: "asc" } }, { subject: { name: "asc" } }],
        select: {
          id: true,
          classId: true,
          subjectId: true,
          targetMarks: true,
          class: { select: { id: true, name: true, nameBn: true, level: true } },
          subject: { select: { id: true, name: true, nameBn: true } },
          papers: {
            where: { deletedAt: null },
            select: { totalMarks: true },
          },
        },
      },
    },
  });
  if (!exam) notFound();

  const academicYear = exam.academicYear || String(new Date().getFullYear());

  const classesMap = new Map<
    string,
    { id: string; name: string; nameBn: string; level: number }
  >();
  const subjectsByClass = new Map<
    string,
    { id: string; name: string; nameBn: string; slotId: string; fullMarks: number }[]
  >();

  for (const slot of exam.slots) {
    classesMap.set(slot.class.id, slot.class);
    const list = subjectsByClass.get(slot.classId) ?? [];
    if (!list.some((s) => s.id === slot.subjectId)) {
      const paperMarks = slot.papers.reduce((sum, p) => sum + p.totalMarks, 0);
      list.push({
        id: slot.subject.id,
        name: slot.subject.name,
        nameBn: slot.subject.nameBn,
        slotId: slot.id,
        fullMarks: slot.targetMarks ?? (paperMarks > 0 ? paperMarks : 100),
      });
      subjectsByClass.set(slot.classId, list);
    }
  }

  const classes = Array.from(classesMap.values()).sort((a, b) => a.level - b.level);
  const selectedClassId =
    typeof query.classId === "string" && classesMap.has(query.classId)
      ? query.classId
      : classes[0]?.id ?? "";

  const classSubjects = subjectsByClass.get(selectedClassId) ?? [];
  const selectedSubjectId =
    typeof query.subjectId === "string" &&
    classSubjects.some((s) => s.id === query.subjectId)
      ? query.subjectId
      : classSubjects[0]?.id ?? "";

  const selectedSlot =
    classSubjects.find((s) => s.id === selectedSubjectId) ?? null;

  const enrollments = selectedClassId
    ? await db.studentEnrollment.findMany({
        where: {
          institutionId: tenant.institution.id,
          academicYear,
          classId: selectedClassId,
          student: { status: "ACTIVE", deletedAt: null },
        },
        orderBy: [{ section: "asc" }, { rollNumber: "asc" }],
        select: {
          id: true,
          section: true,
          rollNumber: true,
          student: { select: { id: true, studentCode: true, name: true, nameBn: true } },
          marks: {
            where: {
              examId: exam.id,
              ...(selectedSubjectId ? { subjectId: selectedSubjectId } : {}),
            },
            select: {
              cqMarks: true,
              mcqMarks: true,
              practicalMarks: true,
              cqFullMarks: true,
              mcqFullMarks: true,
              obtainedMarks: true,
              fullMarks: true,
              isOptional: true,
              isAbsent: true,
              remarks: true,
            },
          },
        },
      })
    : [];

  const canManage =
    can(tenant, PERMISSIONS.resultManage) ||
    can(tenant, PERMISSIONS.examUpdate);

  return (
    <MarksEntryWorkspace
      exam={{
        id: exam.id,
        name: exam.name,
        academicYear,
        countsForResult: exam.countsForResult,
        separatePass: exam.separatePass,
        passMarkPercent: exam.passMarkPercent,
        gpaScale: parseGpaScale(exam.gpaScale),
        resultsLocked: exam.resultsLocked,
      }}
      classes={classes}
      subjects={classSubjects}
      selectedClassId={selectedClassId}
      selectedSubjectId={selectedSubjectId}
      selectedSlotId={selectedSlot?.slotId ?? null}
      defaultFullMarks={selectedSlot?.fullMarks ?? 100}
      canManage={canManage}
      students={enrollments.map((e) => {
        const mark = e.marks[0] ?? null;
        return {
          enrollmentId: e.id,
          section: e.section,
          rollNumber: e.rollNumber,
          studentCode: e.student.studentCode,
          name: e.student.name,
          nameBn: e.student.nameBn,
          cqMarks: mark?.cqMarks ?? null,
          mcqMarks: mark?.mcqMarks ?? null,
          practicalMarks: mark?.practicalMarks ?? null,
          cqFullMarks: mark?.cqFullMarks ?? null,
          mcqFullMarks: mark?.mcqFullMarks ?? null,
          obtainedMarks: mark?.obtainedMarks ?? 0,
          fullMarks: mark?.fullMarks ?? (selectedSlot?.fullMarks ?? 100),
          isOptional: mark?.isOptional ?? false,
          isAbsent: mark?.isAbsent ?? false,
          remarks: mark?.remarks ?? "",
        };
      })}
    />
  );
}
