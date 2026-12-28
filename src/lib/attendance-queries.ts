import {
  readWeeklyHolidays,
  resolveDateHoliday,
  type InstitutionHolidayItem,
} from "@/lib/attendance-holidays";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import type { StaffCategoryValue } from "@/lib/staff-types";
import { can, type TenantContext } from "@/lib/tenant";

export type AttendanceStatusValue = "PRESENT" | "ABSENT" | "LATE" | "LEAVE";

export type AttendanceStudentRow = {
  enrollmentId: string;
  studentId: string;
  rollNumber: number;
  name: string;
  nameBn: string | null;
  photoUrl: string | null;
  status: AttendanceStatusValue;
};

export type AttendanceSheetData = {
  academicYear: string;
  classId: string;
  section: string;
  date: string;
  taken: boolean;
  savedAt: string | null;
  savedBy: string | null;
  students: AttendanceStudentRow[];
};

export type MonthlyReportDay = {
  day: number;
  iso: string;
  weekday: number;
  isWeeklyHoliday: boolean;
  holidayTitle: string | null;
  holidayTitleBn: string | null;
  taken: boolean;
};

export type MonthlyReportStudentRow = {
  enrollmentId: string;
  studentId: string;
  rollNumber: number;
  name: string;
  nameBn: string | null;
  byDay: Record<number, AttendanceStatusValue>;
  present: number;
  absent: number;
  late: number;
  leave: number;
  recordedDays: number;
  attendancePct: number | null;
};

export type MonthlyAttendanceReportData = {
  academicYear: string;
  classId: string;
  section: string;
  yearMonth: string; // YYYY-MM
  days: MonthlyReportDay[];
  students: MonthlyReportStudentRow[];
  summary: {
    totalStudents: number;
    takenDays: number;
    holidayDays: number;
    averagePct: number | null;
  };
};

export type StaffAttendanceRow = {
  staffId: string;
  employeeCode: string;
  name: string;
  nameBn: string | null;
  category: StaffCategoryValue;
  designation: string | null;
  designationBn: string | null;
  status: AttendanceStatusValue;
  inTime: string | null;
  outTime: string | null;
  note: string | null;
};

export type StaffAttendanceSheetData = {
  date: string;
  taken: boolean;
  savedAt: string | null;
  savedBy: string | null;
  staff: StaffAttendanceRow[];
};

export type MonthlyStaffReportDayEntry = {
  status: AttendanceStatusValue;
  inTime: string | null;
  outTime: string | null;
};

export type MonthlyStaffReportRow = {
  staffId: string;
  employeeCode: string;
  name: string;
  nameBn: string | null;
  category: StaffCategoryValue;
  designation: string | null;
  designationBn: string | null;
  byDay: Record<number, MonthlyStaffReportDayEntry>;
  present: number;
  absent: number;
  late: number;
  leave: number;
  recordedDays: number;
  attendancePct: number | null;
};

export type MonthlyStaffAttendanceReportData = {
  yearMonth: string;
  days: MonthlyReportDay[];
  staff: MonthlyStaffReportRow[];
  summary: {
    totalStaff: number;
    takenDays: number;
    holidayDays: number;
    averagePct: number | null;
  };
};

/**
 * Live DB check for Staff Attendance access:
 * - Platform admins (support mode) & Institution Admins (`staff.manage`) always have access.
 * - Other login members only have access when explicitly granted `canManageStaffAttendance`.
 */
export async function canAccessStaffAttendance(
  tenant: TenantContext,
): Promise<boolean> {
  if (tenant.user.isPlatformAdmin || can(tenant, PERMISSIONS.staffManage)) {
    return true;
  }
  if (!tenant.membership?.id) return false;
  const mem = await db.membership.findUnique({
    where: { id: tenant.membership.id },
    select: { status: true, canManageStaffAttendance: true },
  });
  return Boolean(mem && mem.status === "ACTIVE" && mem.canManageStaffAttendance);
}

export function parseAttendanceIsoDate(raw: string): Date | null {
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return dt;
}

export function parseYearMonth(
  raw: string,
): { year: number; month: number; daysInMonth: number } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12 || year < 2000 || year > 2100) return null;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { year, month, daysInMonth };
}

export function toIsoDateUtc(date: Date): string {
  const y = String(date.getUTCFullYear()).padStart(4, "0");
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function todayIsoInTimezone(timeZone = "Asia/Dhaka"): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export async function loadInstitutionHolidayConfig(institutionId: string): Promise<{
  weeklyHolidays: number[];
  holidays: InstitutionHolidayItem[];
}> {
  const [institution, holidayRows] = await Promise.all([
    db.institution.findUnique({
      where: { id: institutionId },
      select: { settings: true },
    }),
    db.institutionHoliday.findMany({
      where: { institutionId },
      orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        startDate: true,
        endDate: true,
        title: true,
        titleBn: true,
        note: true,
      },
    }),
  ]);

  return {
    weeklyHolidays: readWeeklyHolidays(institution?.settings),
    holidays: holidayRows.map((h) => ({
      id: h.id,
      startDate: toIsoDateUtc(h.startDate),
      endDate: toIsoDateUtc(h.endDate),
      title: h.title,
      titleBn: h.titleBn,
      note: h.note,
    })),
  };
}

export async function loadAttendanceSheetData(params: {
  institutionId: string;
  academicYear: string;
  classId: string;
  section: string;
  date: string;
}): Promise<AttendanceSheetData | null> {
  const dateObj = parseAttendanceIsoDate(params.date);
  if (!dateObj || !params.classId) return null;

  const academicYear = params.academicYear.trim();
  const section = params.section.trim();

  const [enrollments, session] = await Promise.all([
    db.studentEnrollment.findMany({
      where: {
        institutionId: params.institutionId,
        academicYear,
        classId: params.classId,
        section,
        status: { notIn: ["DROPPED", "TRANSFERRED"] },
        student: { deletedAt: null, status: "ACTIVE" },
      },
      orderBy: [{ rollNumber: "asc" }],
      select: {
        id: true,
        rollNumber: true,
        student: {
          select: {
            id: true,
            name: true,
            nameBn: true,
            photoUrl: true,
          },
        },
      },
    }),
    db.attendanceSession.findUnique({
      where: {
        institutionId_academicYear_classId_section_date: {
          institutionId: params.institutionId,
          academicYear,
          classId: params.classId,
          section,
          date: dateObj,
        },
      },
      select: {
        id: true,
        updatedAt: true,
        takenBy: { select: { name: true } },
        updatedBy: { select: { name: true } },
        records: {
          select: {
            enrollmentId: true,
            status: true,
          },
        },
      },
    }),
  ]);

  const statusByEnrollment = new Map<string, AttendanceStatusValue>();
  if (session) {
    for (const rec of session.records) {
      statusByEnrollment.set(rec.enrollmentId, rec.status);
    }
  }

  return {
    academicYear,
    classId: params.classId,
    section,
    date: params.date.trim(),
    taken: Boolean(session),
    savedAt: session ? session.updatedAt.toISOString() : null,
    savedBy: session
      ? (session.updatedBy?.name ?? session.takenBy?.name ?? null)
      : null,
    students: enrollments.map((e) => ({
      enrollmentId: e.id,
      studentId: e.student.id,
      rollNumber: e.rollNumber,
      name: e.student.name,
      nameBn: e.student.nameBn,
      photoUrl: e.student.photoUrl,
      status: statusByEnrollment.get(e.id) ?? "PRESENT",
    })),
  };
}

export async function loadMonthlyAttendanceReportData(params: {
  institutionId: string;
  academicYear: string;
  classId: string;
  section: string;
  yearMonth: string;
}): Promise<MonthlyAttendanceReportData | null> {
  const ym = parseYearMonth(params.yearMonth);
  if (!ym || !params.classId) return null;

  const academicYear = params.academicYear.trim();
  const section = params.section.trim();
  const monthStart = new Date(Date.UTC(ym.year, ym.month - 1, 1));
  const monthEnd = new Date(Date.UTC(ym.year, ym.month - 1, ym.daysInMonth));

  const [enrollments, sessions, holidayConfig] = await Promise.all([
    db.studentEnrollment.findMany({
      where: {
        institutionId: params.institutionId,
        academicYear,
        classId: params.classId,
        section,
        status: { notIn: ["DROPPED", "TRANSFERRED"] },
        student: { deletedAt: null, status: "ACTIVE" },
      },
      orderBy: [{ rollNumber: "asc" }],
      select: {
        id: true,
        rollNumber: true,
        student: {
          select: {
            id: true,
            name: true,
            nameBn: true,
          },
        },
      },
    }),
    db.attendanceSession.findMany({
      where: {
        institutionId: params.institutionId,
        academicYear,
        classId: params.classId,
        section,
        date: { gte: monthStart, lte: monthEnd },
      },
      select: {
        date: true,
        records: {
          select: {
            enrollmentId: true,
            status: true,
          },
        },
      },
    }),
    loadInstitutionHolidayConfig(params.institutionId),
  ]);

  const takenDaySet = new Set<number>();
  const statusMatrix = new Map<string, Map<number, AttendanceStatusValue>>();

  for (const s of sessions) {
    const dayNum = s.date.getUTCDate();
    takenDaySet.add(dayNum);
    for (const rec of s.records) {
      let byDay = statusMatrix.get(rec.enrollmentId);
      if (!byDay) {
        byDay = new Map<number, AttendanceStatusValue>();
        statusMatrix.set(rec.enrollmentId, byDay);
      }
      byDay.set(dayNum, rec.status);
    }
  }

  const mm = String(ym.month).padStart(2, "0");
  const days: MonthlyReportDay[] = [];
  let holidayDays = 0;

  for (let d = 1; d <= ym.daysInMonth; d += 1) {
    const iso = `${ym.year}-${mm}-${String(d).padStart(2, "0")}`;
    const info = resolveDateHoliday(
      iso,
      holidayConfig.weeklyHolidays,
      holidayConfig.holidays,
    );
    const special = info.specialHolidays[0] ?? null;
    const isHoliday = info.isWeeklyHoliday || Boolean(special);
    if (isHoliday && !takenDaySet.has(d)) holidayDays += 1;

    days.push({
      day: d,
      iso,
      weekday: info.weekday,
      isWeeklyHoliday: info.isWeeklyHoliday,
      holidayTitle: special?.title ?? null,
      holidayTitleBn: special?.titleBn ?? null,
      taken: takenDaySet.has(d),
    });
  }

  let totalAttended = 0;
  let totalRecorded = 0;

  const students: MonthlyReportStudentRow[] = enrollments.map((e) => {
    const dayMap = statusMatrix.get(e.id);
    const byDay: Record<number, AttendanceStatusValue> = {};
    let present = 0;
    let absent = 0;
    let late = 0;
    let leave = 0;

    if (dayMap) {
      for (const [dayNum, status] of dayMap.entries()) {
        byDay[dayNum] = status;
        if (status === "PRESENT") present += 1;
        else if (status === "ABSENT") absent += 1;
        else if (status === "LATE") late += 1;
        else if (status === "LEAVE") leave += 1;
      }
    }

    const recordedDays = present + absent + late + leave;
    const attended = present + late;
    totalAttended += attended;
    totalRecorded += recordedDays;

    return {
      enrollmentId: e.id,
      studentId: e.student.id,
      rollNumber: e.rollNumber,
      name: e.student.name,
      nameBn: e.student.nameBn,
      byDay,
      present,
      absent,
      late,
      leave,
      recordedDays,
      attendancePct:
        recordedDays > 0 ? Math.round((attended / recordedDays) * 100) : null,
    };
  });

  return {
    academicYear,
    classId: params.classId,
    section,
    yearMonth: `${ym.year}-${mm}`,
    days,
    students,
    summary: {
      totalStudents: students.length,
      takenDays: takenDaySet.size,
      holidayDays,
      averagePct:
        totalRecorded > 0
          ? Math.round((totalAttended / totalRecorded) * 100)
          : null,
    },
  };
}

export async function loadStaffAttendanceSheetData(params: {
  institutionId: string;
  date: string;
}): Promise<StaffAttendanceSheetData | null> {
  const dateObj = parseAttendanceIsoDate(params.date);
  if (!dateObj) return null;

  const [staffRows, session] = await Promise.all([
    db.staffMember.findMany({
      where: {
        institutionId: params.institutionId,
        deletedAt: null,
        status: { not: "INACTIVE" },
      },
      orderBy: [{ employeeCode: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        employeeCode: true,
        name: true,
        nameBn: true,
        category: true,
        designation: true,
        designationBn: true,
        status: true,
      },
    }),
    db.staffAttendanceSession.findUnique({
      where: {
        institutionId_date: {
          institutionId: params.institutionId,
          date: dateObj,
        },
      },
      select: {
        id: true,
        updatedAt: true,
        takenBy: { select: { name: true } },
        updatedBy: { select: { name: true } },
        records: {
          select: {
            staffId: true,
            status: true,
            inTime: true,
            outTime: true,
            note: true,
          },
        },
      },
    }),
  ]);

  const recordByStaff = new Map<
    string,
    {
      status: AttendanceStatusValue;
      inTime: string | null;
      outTime: string | null;
      note: string | null;
    }
  >();
  if (session) {
    for (const r of session.records) {
      recordByStaff.set(r.staffId, {
        status: r.status,
        inTime: r.inTime,
        outTime: r.outTime,
        note: r.note,
      });
    }
  }

  return {
    date: params.date.trim(),
    taken: Boolean(session),
    savedAt: session ? session.updatedAt.toISOString() : null,
    savedBy: session
      ? (session.updatedBy?.name ?? session.takenBy?.name ?? null)
      : null,
    staff: staffRows.map((s) => {
      const saved = recordByStaff.get(s.id);
      const defaultStatus: AttendanceStatusValue =
        s.status === "ON_LEAVE" ? "LEAVE" : "PRESENT";
      return {
        staffId: s.id,
        employeeCode: s.employeeCode,
        name: s.name,
        nameBn: s.nameBn,
        category: s.category,
        designation: s.designation,
        designationBn: s.designationBn,
        status: saved?.status ?? defaultStatus,
        inTime: saved?.inTime ?? null,
        outTime: saved?.outTime ?? null,
        note: saved?.note ?? null,
      };
    }),
  };
}

export async function loadMonthlyStaffAttendanceReportData(params: {
  institutionId: string;
  yearMonth: string;
}): Promise<MonthlyStaffAttendanceReportData | null> {
  const ym = parseYearMonth(params.yearMonth);
  if (!ym) return null;

  const monthStart = new Date(Date.UTC(ym.year, ym.month - 1, 1));
  const monthEnd = new Date(Date.UTC(ym.year, ym.month - 1, ym.daysInMonth));

  const [staffRows, sessions, holidayConfig] = await Promise.all([
    db.staffMember.findMany({
      where: {
        institutionId: params.institutionId,
        deletedAt: null,
        status: { not: "INACTIVE" },
      },
      orderBy: [{ employeeCode: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        employeeCode: true,
        name: true,
        nameBn: true,
        category: true,
        designation: true,
        designationBn: true,
      },
    }),
    db.staffAttendanceSession.findMany({
      where: {
        institutionId: params.institutionId,
        date: { gte: monthStart, lte: monthEnd },
      },
      select: {
        date: true,
        records: {
          select: {
            staffId: true,
            status: true,
            inTime: true,
            outTime: true,
          },
        },
      },
    }),
    loadInstitutionHolidayConfig(params.institutionId),
  ]);

  const takenDaySet = new Set<number>();
  const matrix = new Map<string, Map<number, MonthlyStaffReportDayEntry>>();

  for (const s of sessions) {
    const dayNum = s.date.getUTCDate();
    takenDaySet.add(dayNum);
    for (const rec of s.records) {
      let byDay = matrix.get(rec.staffId);
      if (!byDay) {
        byDay = new Map<number, MonthlyStaffReportDayEntry>();
        matrix.set(rec.staffId, byDay);
      }
      byDay.set(dayNum, {
        status: rec.status,
        inTime: rec.inTime,
        outTime: rec.outTime,
      });
    }
  }

  const mm = String(ym.month).padStart(2, "0");
  const days: MonthlyReportDay[] = [];
  let holidayDays = 0;

  for (let d = 1; d <= ym.daysInMonth; d += 1) {
    const iso = `${ym.year}-${mm}-${String(d).padStart(2, "0")}`;
    const info = resolveDateHoliday(
      iso,
      holidayConfig.weeklyHolidays,
      holidayConfig.holidays,
    );
    const special = info.specialHolidays[0] ?? null;
    const isHoliday = info.isWeeklyHoliday || Boolean(special);
    if (isHoliday && !takenDaySet.has(d)) holidayDays += 1;

    days.push({
      day: d,
      iso,
      weekday: info.weekday,
      isWeeklyHoliday: info.isWeeklyHoliday,
      holidayTitle: special?.title ?? null,
      holidayTitleBn: special?.titleBn ?? null,
      taken: takenDaySet.has(d),
    });
  }

  let totalAttended = 0;
  let totalRecorded = 0;

  const staff: MonthlyStaffReportRow[] = staffRows.map((s) => {
    const dayMap = matrix.get(s.id);
    const byDay: Record<number, MonthlyStaffReportDayEntry> = {};
    let present = 0;
    let absent = 0;
    let late = 0;
    let leave = 0;

    if (dayMap) {
      for (const [dayNum, entry] of dayMap.entries()) {
        byDay[dayNum] = entry;
        if (entry.status === "PRESENT") present += 1;
        else if (entry.status === "ABSENT") absent += 1;
        else if (entry.status === "LATE") late += 1;
        else if (entry.status === "LEAVE") leave += 1;
      }
    }

    const recordedDays = present + absent + late + leave;
    const attended = present + late;
    totalAttended += attended;
    totalRecorded += recordedDays;

    return {
      staffId: s.id,
      employeeCode: s.employeeCode,
      name: s.name,
      nameBn: s.nameBn,
      category: s.category,
      designation: s.designation,
      designationBn: s.designationBn,
      byDay,
      present,
      absent,
      late,
      leave,
      recordedDays,
      attendancePct:
        recordedDays > 0 ? Math.round((attended / recordedDays) * 100) : null,
    };
  });

  return {
    yearMonth: `${ym.year}-${mm}`,
    days,
    staff,
    summary: {
      totalStaff: staff.length,
      takenDays: takenDaySet.size,
      holidayDays,
      averagePct:
        totalRecorded > 0
          ? Math.round((totalAttended / totalRecorded) * 100)
          : null,
    },
  };
}
