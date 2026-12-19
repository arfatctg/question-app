import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { ResultCardLocked } from "@/components/institution/result-card-locked";
import { hasResultCardAccess } from "@/lib/result-card-access";
import { curriculumOwnerClassId } from "@/lib/taxonomy-alias";
import { can, requireTenant } from "@/lib/tenant";
import { AdmitCardsWorkspace } from "./admit-cards-workspace";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Admit cards") };
}

export default async function ExamAdmitCardsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.studentView) && !can(tenant, PERMISSIONS.examView)) {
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
        slots: {
          orderBy: [
            { class: { level: "asc" } },
            { subject: { order: "asc" } },
            { subject: { name: "asc" } },
          ],
          select: {
            id: true,
            classId: true,
            subjectId: true,
            examDate: true,
            examTime: true,
            class: { select: { id: true, name: true, nameBn: true, level: true } },
            subject: { select: { id: true, name: true, nameBn: true } },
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

  const ownerClassId = selectedClassId
    ? await curriculumOwnerClassId(selectedClassId)
    : "";
  const classSubjects = ownerClassId
    ? await db.classSubject.findMany({
        where: { classId: ownerClassId },
        select: { subjectId: true, subjectCode: true },
      })
    : [];
  const codeBySubject = new Map(
    classSubjects.map((cs) => [cs.subjectId, cs.subjectCode]),
  );

  // Deduplicate slots per subject for the selected class
  const routineMap = new Map<
    string,
    {
      slotId: string;
      subjectId: string;
      subjectName: string;
      subjectNameBn: string;
      subjectCode: string | null;
      examDate: string;
      examTime: string;
    }
  >();
  for (const s of exam.slots) {
    if (s.classId !== selectedClassId) continue;
    if (!routineMap.has(s.subjectId)) {
      routineMap.set(s.subjectId, {
        slotId: s.id,
        subjectId: s.subjectId,
        subjectName: s.subject.name,
        subjectNameBn: s.subject.nameBn,
        subjectCode: codeBySubject.get(s.subjectId) ?? null,
        examDate: s.examDate ? s.examDate.toISOString().slice(0, 10) : "",
        examTime: s.examTime ?? "",
      });
    }
  }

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
          class: { select: { name: true, nameBn: true } },
          student: {
            select: {
              id: true,
              studentCode: true,
              name: true,
              nameBn: true,
              fatherName: true,
              guardianName: true,
              photoUrl: true,
            },
          },
        },
      })
    : [];

  const canManage =
    can(tenant, PERMISSIONS.resultManage) ||
    can(tenant, PERMISSIONS.examUpdate);

  return (
    <AdmitCardsWorkspace
      institution={institution}
      exam={{
        id: exam.id,
        name: exam.name,
        nameBn: exam.nameBn,
        academicYear,
      }}
      classes={classes}
      selectedClassId={selectedClassId}
      routine={Array.from(routineMap.values())}
      canManage={canManage}
      students={enrollments.map((e) => ({
        enrollmentId: e.id,
        section: e.section,
        rollNumber: e.rollNumber,
        className: e.class.name,
        classNameBn: e.class.nameBn,
        studentCode: e.student.studentCode,
        name: e.student.name,
        nameBn: e.student.nameBn,
        fatherName: e.student.fatherName,
        guardianName: e.student.guardianName,
        photoUrl: e.student.photoUrl,
      }))}
    />
  );
}
