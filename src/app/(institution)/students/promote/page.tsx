import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { filterClassesByEnabledLevels } from "@/lib/institution-types";
import { PERMISSIONS } from "@/lib/permissions";
import { ResultCardLocked } from "@/components/institution/result-card-locked";
import { hasStudentDirectoryAccess } from "@/lib/result-card-access";
import { can, requireTenant } from "@/lib/tenant";
import { PromoteWorkspace } from "./promote-workspace";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Promote students") };
}

export default async function PromoteStudentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tenant = await requireTenant();
  if (!can(tenant, PERMISSIONS.studentManage) && !can(tenant, PERMISSIONS.examUpdate)) {
    redirect("/students?denied=1");
  }
  if (!(await hasStudentDirectoryAccess(tenant.institution.id))) {
    return <ResultCardLocked />;
  }

  const params = await searchParams;
  const currentYear = String(new Date().getFullYear());
  const fromYear =
    typeof params.fromYear === "string" && params.fromYear.trim()
      ? params.fromYear.trim()
      : currentYear;
  const nextYear = String((Number.parseInt(fromYear, 10) || Number(currentYear)) + 1);

  const [rawClasses, exams] = await Promise.all([
    db.class.findMany({
      where: { isActive: true },
      orderBy: { level: "asc" },
      select: { id: true, name: true, nameBn: true, level: true },
    }),
    db.exam.findMany({
      where: {
        institutionId: tenant.institution.id,
        countsForResult: true,
        deletedAt: null,
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        academicYear: true,
        weightage: true,
      },
    }),
  ]);

  const classes = filterClassesByEnabledLevels(
    rawClasses,
    tenant.institution.enabledClassLevels,
  );

  return (
    <PromoteWorkspace
      initialFromYear={fromYear}
      initialToYear={nextYear}
      classes={classes}
      exams={exams}
    />
  );
}
