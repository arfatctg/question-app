"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { getT } from "@/i18n/server";
import {
  mergeWeeklyHolidays,
  normalizeWeeklyHolidays,
  type InstitutionHolidayItem,
} from "@/lib/attendance-holidays";
import {
  canAccessStaffAttendance,
  loadAttendanceSheetData,
  loadMonthlyAttendanceReportData,
  loadMonthlyStaffAttendanceReportData,
  loadStaffAttendanceSheetData,
  parseAttendanceIsoDate,
  toIsoDateUtc,
  type AttendanceSheetData,
  type AttendanceStatusValue,
  type MonthlyAttendanceReportData,
  type MonthlyStaffAttendanceReportData,
  type StaffAttendanceSheetData,
} from "@/lib/attendance-queries";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import { hasAttendanceAccess } from "@/lib/result-card-access";
import { requireWriteAccess } from "@/lib/subscription-access";
import { can, requireTenant, type TenantContext } from "@/lib/tenant";

const VALID_STATUSES = new Set<AttendanceStatusValue>([
  "PRESENT",
  "ABSENT",
  "LATE",
  "LEAVE",
]);

function canViewAttendance(tenant: TenantContext) {
  return (
    can(tenant, PERMISSIONS.studentView) || can(tenant, PERMISSIONS.examView)
  );
}

function canTakeAttendance(tenant: TenantContext) {
  return (
    can(tenant, PERMISSIONS.studentManage) ||
    can(tenant, PERMISSIONS.examUpdate)
  );
}

function canManageHolidays(tenant: TenantContext) {
  return (
    can(tenant, PERMISSIONS.settingsManage) ||
    can(tenant, PERMISSIONS.institutionManage) ||
    can(tenant, PERMISSIONS.studentManage)
  );
}

export async function getAttendanceSheet(input: {
  academicYear: string;
  classId: string;
  section: string;
  date: string;
}): Promise<
  { ok: true; data: AttendanceSheetData } | { ok: false; error: string }
> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!canViewAttendance(tenant)) {
    return { ok: false, error: t("Permission denied.") };
  }
  if (!(await hasAttendanceAccess(tenant.institution.id))) {
    return { ok: false, error: t("Attendance module is locked") };
  }

  const data = await loadAttendanceSheetData({
    institutionId: tenant.institution.id,
    academicYear: input.academicYear,
    classId: input.classId,
    section: input.section,
    date: input.date,
  });
  if (!data) {
    return { ok: false, error: t("Enter valid dates.") };
  }
  return { ok: true, data };
}

export async function getMonthlyAttendanceReport(input: {
  academicYear: string;
  classId: string;
  section: string;
  yearMonth: string;
}): Promise<
  | { ok: true; data: MonthlyAttendanceReportData }
  | { ok: false; error: string }
> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!canViewAttendance(tenant)) {
    return { ok: false, error: t("Permission denied.") };
  }
  if (!(await hasAttendanceAccess(tenant.institution.id))) {
    return { ok: false, error: t("Attendance module is locked") };
  }

  const data = await loadMonthlyAttendanceReportData({
    institutionId: tenant.institution.id,
    academicYear: input.academicYear,
    classId: input.classId,
    section: input.section,
    yearMonth: input.yearMonth,
  });
  if (!data) {
    return { ok: false, error: t("Enter valid dates.") };
  }
  return { ok: true, data };
}

export async function saveAttendanceSheet(input: {
  academicYear: string;
  classId: string;
  section: string;
  date: string;
  entries: { enrollmentId: string; status: AttendanceStatusValue }[];
}): Promise<
  | {
      ok: true;
      savedAt: string;
      savedBy: string;
      counts: { present: number; absent: number; late: number; leave: number };
    }
  | { ok: false; error: string }
> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!canTakeAttendance(tenant)) {
    return { ok: false, error: t("Permission denied.") };
  }
  if (!(await hasAttendanceAccess(tenant.institution.id))) {
    return { ok: false, error: t("Attendance module is locked") };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: write.error };

  const dateObj = parseAttendanceIsoDate(input.date);
  if (!dateObj) return { ok: false, error: t("Enter valid dates.") };

  const academicYear = input.academicYear.trim();
  const classId = input.classId.trim();
  const section = input.section.trim();
  if (!academicYear || !classId) {
    return { ok: false, error: t("Select a class first.") };
  }

  const enrollments = await db.studentEnrollment.findMany({
    where: {
      institutionId: tenant.institution.id,
      academicYear,
      classId,
      section,
      status: { notIn: ["DROPPED", "TRANSFERRED"] },
      student: { deletedAt: null, status: "ACTIVE" },
    },
    select: { id: true },
  });

  if (enrollments.length === 0) {
    return {
      ok: false,
      error: t("No students found in this class and section."),
    };
  }

  const inputById = new Map<string, AttendanceStatusValue>();
  for (const entry of input.entries) {
    if (VALID_STATUSES.has(entry.status)) {
      inputById.set(entry.enrollmentId, entry.status);
    }
  }

  const normalized = enrollments.map((e) => ({
    enrollmentId: e.id,
    status: inputById.get(e.id) ?? ("PRESENT" as AttendanceStatusValue),
  }));

  const savedSession = await db.$transaction(async (tx) => {
    const session = await tx.attendanceSession.upsert({
      where: {
        institutionId_academicYear_classId_section_date: {
          institutionId: tenant.institution.id,
          academicYear,
          classId,
          section,
          date: dateObj,
        },
      },
      create: {
        institutionId: tenant.institution.id,
        academicYear,
        classId,
        section,
        date: dateObj,
        takenById: tenant.user.id,
        updatedById: tenant.user.id,
      },
      update: {
        updatedById: tenant.user.id,
      },
      select: { id: true, updatedAt: true },
    });

    await tx.attendanceRecord.deleteMany({
      where: { sessionId: session.id },
    });

    await tx.attendanceRecord.createMany({
      data: normalized.map((item) => ({
        institutionId: tenant.institution.id,
        sessionId: session.id,
        enrollmentId: item.enrollmentId,
        date: dateObj,
        status: item.status,
      })),
    });

    return session;
  });

  const counts = { present: 0, absent: 0, late: 0, leave: 0 };
  for (const item of normalized) {
    if (item.status === "PRESENT") counts.present += 1;
    else if (item.status === "ABSENT") counts.absent += 1;
    else if (item.status === "LATE") counts.late += 1;
    else if (item.status === "LEAVE") counts.leave += 1;
  }

  await recordAudit({
    action: "attendance.saved",
    entityType: "AttendanceSession",
    entityId: savedSession.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: {
      academicYear,
      classId,
      section,
      date: input.date.trim(),
      total: normalized.length,
      ...counts,
    },
  });

  revalidatePath("/attendance");

  return {
    ok: true,
    savedAt: savedSession.updatedAt.toISOString(),
    savedBy: tenant.user.name,
    counts,
  };
}

export async function updateWeeklyHolidays(input: {
  days: number[];
}): Promise<{ ok: true; days: number[] } | { ok: false; error: string }> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!canManageHolidays(tenant)) {
    return { ok: false, error: t("Permission denied.") };
  }
  if (!(await hasAttendanceAccess(tenant.institution.id))) {
    return { ok: false, error: t("Attendance module is locked") };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: write.error };

  const days = normalizeWeeklyHolidays(input.days);

  const inst = await db.institution.findUnique({
    where: { id: tenant.institution.id },
    select: { settings: true },
  });
  if (!inst) return { ok: false, error: t("Something went wrong.") };

  const nextSettings = mergeWeeklyHolidays(inst.settings, days);
  await db.institution.update({
    where: { id: tenant.institution.id },
    data: { settings: nextSettings as Prisma.InputJsonObject },
  });

  await recordAudit({
    action: "attendance.weekly_holidays_updated",
    entityType: "Institution",
    entityId: tenant.institution.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { weeklyHolidays: days },
  });

  revalidatePath("/attendance");
  return { ok: true, days };
}

export async function createInstitutionHoliday(input: {
  startDate: string;
  endDate?: string;
  title: string;
  titleBn?: string;
  note?: string;
}): Promise<
  { ok: true; holiday: InstitutionHolidayItem } | { ok: false; error: string }
> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!canManageHolidays(tenant)) {
    return { ok: false, error: t("Permission denied.") };
  }
  if (!(await hasAttendanceAccess(tenant.institution.id))) {
    return { ok: false, error: t("Attendance module is locked") };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: write.error };

  const title = input.title.trim().slice(0, 120);
  if (title.length < 2) {
    return { ok: false, error: t("Enter a holiday name.") };
  }

  const start = parseAttendanceIsoDate(input.startDate);
  const end = parseAttendanceIsoDate(
    (input.endDate ?? "").trim() || input.startDate,
  );
  if (!start || !end) {
    return { ok: false, error: t("Enter valid dates.") };
  }
  if (end < start) {
    return {
      ok: false,
      error: t("The end date must be on or after the start date."),
    };
  }

  const created = await db.institutionHoliday.create({
    data: {
      institutionId: tenant.institution.id,
      startDate: start,
      endDate: end,
      title,
      titleBn: (input.titleBn ?? "").trim().slice(0, 120) || null,
      note: (input.note ?? "").trim().slice(0, 300) || null,
      createdById: tenant.user.id,
    },
    select: {
      id: true,
      startDate: true,
      endDate: true,
      title: true,
      titleBn: true,
      note: true,
    },
  });

  await recordAudit({
    action: "attendance.holiday_created",
    entityType: "InstitutionHoliday",
    entityId: created.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: {
      title: created.title,
      startDate: toIsoDateUtc(created.startDate),
      endDate: toIsoDateUtc(created.endDate),
    },
  });

  revalidatePath("/attendance");
  return {
    ok: true,
    holiday: {
      id: created.id,
      startDate: toIsoDateUtc(created.startDate),
      endDate: toIsoDateUtc(created.endDate),
      title: created.title,
      titleBn: created.titleBn,
      note: created.note,
    },
  };
}

export async function deleteInstitutionHoliday(input: {
  id: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!canManageHolidays(tenant)) {
    return { ok: false, error: t("Permission denied.") };
  }
  if (!(await hasAttendanceAccess(tenant.institution.id))) {
    return { ok: false, error: t("Attendance module is locked") };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: write.error };

  const existing = await db.institutionHoliday.findFirst({
    where: { id: input.id, institutionId: tenant.institution.id },
    select: { id: true, title: true },
  });
  if (!existing) return { ok: false, error: t("Holiday not found.") };

  await db.institutionHoliday.delete({ where: { id: existing.id } });

  await recordAudit({
    action: "attendance.holiday_deleted",
    entityType: "InstitutionHoliday",
    entityId: existing.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { title: existing.title },
  });

  revalidatePath("/attendance");
  return { ok: true };
}

const TIME_HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function normalizeTimeValue(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  return TIME_HHMM_RE.test(trimmed) ? trimmed : null;
}

export async function getStaffAttendanceSheet(input: {
  date: string;
}): Promise<
  { ok: true; data: StaffAttendanceSheetData } | { ok: false; error: string }
> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!(await hasAttendanceAccess(tenant.institution.id))) {
    return { ok: false, error: t("Attendance module is locked") };
  }
  if (!(await canAccessStaffAttendance(tenant))) {
    return { ok: false, error: t("Permission denied.") };
  }

  const data = await loadStaffAttendanceSheetData({
    institutionId: tenant.institution.id,
    date: input.date,
  });
  if (!data) {
    return { ok: false, error: t("Enter valid dates.") };
  }
  return { ok: true, data };
}

export async function getMonthlyStaffAttendanceReport(input: {
  yearMonth: string;
}): Promise<
  | { ok: true; data: MonthlyStaffAttendanceReportData }
  | { ok: false; error: string }
> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!(await hasAttendanceAccess(tenant.institution.id))) {
    return { ok: false, error: t("Attendance module is locked") };
  }
  if (!(await canAccessStaffAttendance(tenant))) {
    return { ok: false, error: t("Permission denied.") };
  }

  const data = await loadMonthlyStaffAttendanceReportData({
    institutionId: tenant.institution.id,
    yearMonth: input.yearMonth,
  });
  if (!data) {
    return { ok: false, error: t("Enter valid dates.") };
  }
  return { ok: true, data };
}

export async function saveStaffAttendanceSheet(input: {
  date: string;
  entries: {
    staffId: string;
    status: AttendanceStatusValue;
    inTime?: string | null;
    outTime?: string | null;
    note?: string | null;
  }[];
}): Promise<
  | {
      ok: true;
      savedAt: string;
      savedBy: string;
      counts: { present: number; absent: number; late: number; leave: number };
    }
  | { ok: false; error: string }
> {
  const t = await getT();
  const tenant = await requireTenant();
  if (!(await hasAttendanceAccess(tenant.institution.id))) {
    return { ok: false, error: t("Attendance module is locked") };
  }
  if (!(await canAccessStaffAttendance(tenant))) {
    return { ok: false, error: t("Permission denied.") };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: write.error };

  const dateObj = parseAttendanceIsoDate(input.date);
  if (!dateObj) return { ok: false, error: t("Enter valid dates.") };

  const activeStaff = await db.staffMember.findMany({
    where: {
      institutionId: tenant.institution.id,
      deletedAt: null,
      status: { not: "INACTIVE" },
    },
    select: { id: true, status: true },
  });

  if (activeStaff.length === 0) {
    return { ok: false, error: t("No active staff members found.") };
  }

  const inputById = new Map<
    string,
    {
      status: AttendanceStatusValue;
      inTime: string | null;
      outTime: string | null;
      note: string | null;
    }
  >();
  for (const entry of input.entries) {
    if (!VALID_STATUSES.has(entry.status)) continue;
    const isOff = entry.status === "ABSENT" || entry.status === "LEAVE";
    inputById.set(entry.staffId, {
      status: entry.status,
      inTime: isOff ? null : normalizeTimeValue(entry.inTime),
      outTime: isOff ? null : normalizeTimeValue(entry.outTime),
      note: (entry.note ?? "").trim().slice(0, 200) || null,
    });
  }

  const normalized = activeStaff.map((s) => {
    const provided = inputById.get(s.id);
    if (provided) return { staffId: s.id, ...provided };
    return {
      staffId: s.id,
      status: (s.status === "ON_LEAVE"
        ? "LEAVE"
        : "PRESENT") as AttendanceStatusValue,
      inTime: null,
      outTime: null,
      note: null,
    };
  });

  const savedSession = await db.$transaction(async (tx) => {
    const session = await tx.staffAttendanceSession.upsert({
      where: {
        institutionId_date: {
          institutionId: tenant.institution.id,
          date: dateObj,
        },
      },
      create: {
        institutionId: tenant.institution.id,
        date: dateObj,
        takenById: tenant.user.id,
        updatedById: tenant.user.id,
      },
      update: {
        updatedById: tenant.user.id,
      },
      select: { id: true, updatedAt: true },
    });

    await tx.staffAttendanceRecord.deleteMany({
      where: { sessionId: session.id },
    });

    await tx.staffAttendanceRecord.createMany({
      data: normalized.map((item) => ({
        institutionId: tenant.institution.id,
        sessionId: session.id,
        staffId: item.staffId,
        date: dateObj,
        status: item.status,
        inTime: item.inTime,
        outTime: item.outTime,
        note: item.note,
      })),
    });

    return session;
  });

  const counts = { present: 0, absent: 0, late: 0, leave: 0 };
  for (const item of normalized) {
    if (item.status === "PRESENT") counts.present += 1;
    else if (item.status === "ABSENT") counts.absent += 1;
    else if (item.status === "LATE") counts.late += 1;
    else if (item.status === "LEAVE") counts.leave += 1;
  }

  await recordAudit({
    action: "staff_attendance.saved",
    entityType: "StaffAttendanceSession",
    entityId: savedSession.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: {
      date: input.date.trim(),
      total: normalized.length,
      ...counts,
    },
  });

  revalidatePath("/attendance");
  return {
    ok: true,
    savedAt: savedSession.updatedAt.toISOString(),
    savedBy: tenant.user.name,
    counts,
  };
}
