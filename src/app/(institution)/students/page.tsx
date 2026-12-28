import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { filterClassesByEnabledLevels } from "@/lib/institution-types";
import { PERMISSIONS } from "@/lib/permissions";
import { ResultCardLocked } from "@/components/institution/result-card-locked";
import { hasStudentDirectoryAccess } from "@/lib/result-card-access";
import { can, requireTenant } from "@/lib/tenant";
import { StudentsWorkspace } from "./students-workspace";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Students & Sessions") };
}

export default async function StudentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.studentView) && !can(tenant, PERMISSIONS.examView)) {
    redirect("/home?denied=1");
  }
  if (!(await hasStudentDirectoryAccess(tenant.institution.id))) {
    return <ResultCardLocked />;
  }

  const params = await searchParams;
  const currentYear = String(new Date().getFullYear());

  const [rawClasses, yearRows] = await Promise.all([
    db.class.findMany({
      where: { isActive: true },
      orderBy: { level: "asc" },
      select: { id: true, name: true, nameBn: true, level: true },
    }),
    db.studentEnrollment.findMany({
      where: { institutionId: tenant.institution.id },
      distinct: ["academicYear"],
      orderBy: { academicYear: "desc" },
      select: { academicYear: true },
    }),
  ]);

  const classes = filterClassesByEnabledLevels(
    rawClasses,
    tenant.institution.enabledClassLevels,
  );

  const years = Array.from(
    new Set([currentYear, ...yearRows.map((r) => r.academicYear)]),
  ).sort((a, b) => b.localeCompare(a));

  const selectedYear =
    typeof params.year === "string" && params.year.trim()
      ? params.year.trim()
      : years[0] ?? currentYear;

  const selectedClassId =
    typeof params.classId === "string" ? params.classId.trim() : "";
  const selectedSection =
    typeof params.section === "string" ? params.section.trim() : "";
  const selectedStatus =
    typeof params.status === "string" ? params.status.trim() : "ACTIVE";
  const q = typeof params.q === "string" ? params.q.trim() : "";

  const enrollments = await db.studentEnrollment.findMany({
    where: {
      institutionId: tenant.institution.id,
      academicYear: selectedYear,
      ...(selectedClassId ? { classId: selectedClassId } : {}),
      ...(selectedSection ? { section: selectedSection } : {}),
      student: {
        deletedAt: null,
        ...(selectedStatus && selectedStatus !== "ALL"
          ? { status: selectedStatus as "ACTIVE" | "INACTIVE" | "TRANSFERRED" }
          : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { nameBn: { contains: q, mode: "insensitive" } },
                { studentCode: { contains: q, mode: "insensitive" } },
                { phone: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
    },
    orderBy: [
      { class: { level: "asc" } },
      { section: "asc" },
      { rollNumber: "asc" },
    ],
    select: {
      id: true,
      academicYear: true,
      classId: true,
      section: true,
      rollNumber: true,
      status: true,
      class: { select: { name: true, nameBn: true } },
      student: {
        select: {
          id: true,
          studentCode: true,
          name: true,
          nameBn: true,
          fatherName: true,
          fatherNameBn: true,
          motherName: true,
          motherNameBn: true,
          guardianName: true,
          guardianNameBn: true,
          dateOfBirth: true,
          phone: true,
          address: true,
          addressBn: true,
          bloodGroup: true,
          photoUrl: true,
          status: true,
          statusNote: true,
        },
      },
    },
  });

  const sections = Array.from(
    new Set(enrollments.map((e) => e.section).filter(Boolean)),
  ).sort();

  const canManage =
    can(tenant, PERMISSIONS.studentManage) ||
    can(tenant, PERMISSIONS.examUpdate);

  return (
    <StudentsWorkspace
      years={years}
      selectedYear={selectedYear}
      selectedClassId={selectedClassId}
      selectedSection={selectedSection}
      selectedStatus={selectedStatus}
      searchQuery={q}
      classes={classes}
      sections={sections}
      canManage={canManage}
      rows={enrollments.map((e) => ({
        enrollmentId: e.id,
        academicYear: e.academicYear,
        classId: e.classId,
        className: e.class.name,
        classNameBn: e.class.nameBn,
        section: e.section,
        rollNumber: e.rollNumber,
        enrollmentStatus: e.status,
        student: {
          ...e.student,
          dateOfBirth: e.student.dateOfBirth
            ? e.student.dateOfBirth.toISOString().slice(0, 10)
            : null,
        },
      }))}
    />
  );
}
