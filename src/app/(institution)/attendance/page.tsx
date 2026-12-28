import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AttendanceLocked } from "@/components/institution/result-card-locked";
import { getT } from "@/i18n/server";
import {
  canAccessStaffAttendance,
  loadAttendanceSheetData,
  loadInstitutionHolidayConfig,
  loadStaffAttendanceSheetData,
  parseAttendanceIsoDate,
  todayIsoInTimezone,
} from "@/lib/attendance-queries";
import { db } from "@/lib/db";
import { filterClassesByEnabledLevels } from "@/lib/institution-types";
import { PERMISSIONS } from "@/lib/permissions";
import { hasAttendanceAccess } from "@/lib/result-card-access";
import { can, requireTenant } from "@/lib/tenant";
import { AttendanceWorkspace } from "./attendance-workspace";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Attendance") };
}

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tenant = await requireTenant();
  if (
    !can(tenant, PERMISSIONS.studentView) &&
    !can(tenant, PERMISSIONS.examView)
  ) {
    redirect("/home?denied=1");
  }
  if (!(await hasAttendanceAccess(tenant.institution.id))) {
    return <AttendanceLocked />;
  }

  const params = await searchParams;
  const institutionId = tenant.institution.id;

  const [
    institution,
    rawClasses,
    enrollmentGroups,
    holidayConfig,
    canManageStaffAttendance,
  ] = await Promise.all([
      db.institution.findUnique({
        where: { id: institutionId },
        select: { name: true, nameBn: true, timezone: true },
      }),
      db.class.findMany({
        where: { isActive: true },
        orderBy: { level: "asc" },
        select: { id: true, name: true, nameBn: true, level: true },
      }),
      db.studentEnrollment.findMany({
        where: {
          institutionId,
          status: { notIn: ["DROPPED", "TRANSFERRED"] },
          student: { deletedAt: null, status: "ACTIVE" },
        },
        distinct: ["academicYear", "classId", "section"],
        select: {
          academicYear: true,
          classId: true,
          section: true,
        },
      }),
      loadInstitutionHolidayConfig(institutionId),
      canAccessStaffAttendance(tenant),
    ]);

  const classes = filterClassesByEnabledLevels(
    rawClasses,
    tenant.institution.enabledClassLevels,
  );

  const todayIso = todayIsoInTimezone(institution?.timezone || "Asia/Dhaka");
  const currentYear = todayIso.slice(0, 4);

  const years = Array.from(
    new Set([currentYear, ...enrollmentGroups.map((g) => g.academicYear)]),
  ).sort((a, b) => b.localeCompare(a));

  const rawYear = typeof params.year === "string" ? params.year.trim() : "";
  const selectedYear =
    rawYear && years.includes(rawYear) ? rawYear : (years[0] ?? currentYear);

  const sectionsMap: Record<string, string[]> = {};
  for (const row of enrollmentGroups) {
    const key = `${row.academicYear}::${row.classId}`;
    if (!sectionsMap[key]) sectionsMap[key] = [];
    if (!sectionsMap[key].includes(row.section)) {
      sectionsMap[key].push(row.section);
    }
  }
  for (const key of Object.keys(sectionsMap)) {
    sectionsMap[key].sort((a, b) => a.localeCompare(b));
  }

  const rawClassId =
    typeof params.classId === "string" ? params.classId.trim() : "";
  const firstClassWithStudents = classes.find(
    (c) => (sectionsMap[`${selectedYear}::${c.id}`]?.length ?? 0) > 0,
  );
  const selectedClassId =
    rawClassId && classes.some((c) => c.id === rawClassId)
      ? rawClassId
      : (firstClassWithStudents?.id ?? classes[0]?.id ?? "");

  const availableSections =
    sectionsMap[`${selectedYear}::${selectedClassId}`] ?? [""];
  const rawSection =
    typeof params.section === "string" ? params.section.trim() : null;
  const selectedSection =
    rawSection !== null && availableSections.includes(rawSection)
      ? rawSection
      : (availableSections[0] ?? "");

  const rawDate = typeof params.date === "string" ? params.date.trim() : "";
  const selectedDate =
    rawDate && parseAttendanceIsoDate(rawDate) ? rawDate : todayIso;

  const rawTab = typeof params.tab === "string" ? params.tab.trim() : "";
  const initialTab =
    rawTab === "report" || rawTab === "holidays"
      ? rawTab
      : rawTab === "staff" && canManageStaffAttendance
        ? "staff"
        : "daily";

  const [initialSheet, initialStaffSheet] = await Promise.all([
    selectedClassId
      ? loadAttendanceSheetData({
          institutionId,
          academicYear: selectedYear,
          classId: selectedClassId,
          section: selectedSection,
          date: selectedDate,
        })
      : Promise.resolve(null),
    canManageStaffAttendance
      ? loadStaffAttendanceSheetData({
          institutionId,
          date: selectedDate,
        })
      : Promise.resolve(null),
  ]);

  const canManage =
    can(tenant, PERMISSIONS.studentManage) ||
    can(tenant, PERMISSIONS.examUpdate);
  const canManageHolidays =
    can(tenant, PERMISSIONS.settingsManage) ||
    can(tenant, PERMISSIONS.institutionManage) ||
    can(tenant, PERMISSIONS.studentManage);

  return (
    <AttendanceWorkspace
      institutionName={institution?.name ?? tenant.institution.name}
      institutionNameBn={institution?.nameBn ?? null}
      todayIso={todayIso}
      years={years}
      classes={classes}
      sectionsMap={sectionsMap}
      canManage={canManage}
      canManageHolidays={canManageHolidays}
      canManageStaffAttendance={canManageStaffAttendance}
      initialTab={initialTab}
      initialYear={selectedYear}
      initialClassId={selectedClassId}
      initialSection={selectedSection}
      initialDate={selectedDate}
      initialWeeklyHolidays={holidayConfig.weeklyHolidays}
      initialHolidays={holidayConfig.holidays}
      initialStaffSheet={initialStaffSheet}
      initialSheet={
        initialSheet ?? {
          academicYear: selectedYear,
          classId: selectedClassId,
          section: selectedSection,
          date: selectedDate,
          taken: false,
          savedAt: null,
          savedBy: null,
          students: [],
        }
      }
    />
  );
}
