"use client";

import * as React from "react";
import Link from "next/link";
import {
  BarChart3,
  Briefcase,
  Calendar,
  CalendarOff,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Loader2,
  RotateCcw,
  Search,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLocale, useT } from "@/i18n/client";
import {
  createInstitutionHoliday,
  getAttendanceSheet,
  saveAttendanceSheet,
} from "@/lib/attendance-actions";
import {
  isDateHoliday,
  resolveDateHoliday,
  weekdayLabel,
  type InstitutionHolidayItem,
} from "@/lib/attendance-holidays";
import type {
  AttendanceSheetData,
  AttendanceStatusValue,
  AttendanceStudentRow,
  StaffAttendanceSheetData,
} from "@/lib/attendance-queries";
import { cn } from "@/lib/utils";
import { AttendanceHolidaysTab } from "./attendance-holidays-tab";
import { AttendanceReportTab } from "./attendance-report-tab";
import { StaffAttendanceTab } from "./staff-attendance-tab";

type ClassOption = {
  id: string;
  name: string;
  nameBn: string;
  level: number;
};

type FilterKey = "ALL" | AttendanceStatusValue;
type TabKey = "daily" | "staff" | "report" | "holidays";

const EMPTY_SECTION_SENTINEL = "__DEFAULT__";

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

function toLocalizedDigits(value: number | string, isBn: boolean): string {
  const s = String(value);
  if (!isBn) return s;
  return s.replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function normalizeBanglaDigits(raw: string): string {
  return raw.replace(/[০-৯]/g, (ch) => {
    const idx = BN_DIGITS.indexOf(ch);
    return idx >= 0 ? String(idx) : ch;
  });
}

function parseRollTokens(raw: string): number[] {
  const normalized = normalizeBanglaDigits(raw);
  const tokens = normalized
    .split(/[\s,;।]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const rolls = new Set<number>();
  for (const token of tokens) {
    const rangeMatch = /^(\d+)\s*[-–]\s*(\d+)$/.exec(token);
    if (rangeMatch) {
      const a = Number.parseInt(rangeMatch[1], 10);
      const b = Number.parseInt(rangeMatch[2], 10);
      const start = Math.min(a, b);
      const end = Math.min(Math.max(a, b), start + 500);
      for (let r = start; r <= end; r += 1) {
        if (r > 0) rolls.add(r);
      }
      continue;
    }
    if (/^\d+$/.test(token)) {
      const n = Number.parseInt(token, 10);
      if (n > 0) rolls.add(n);
    }
  }
  return Array.from(rolls);
}

function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = String(dt.getUTCFullYear()).padStart(4, "0");
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function formatAttendanceDate(iso: string, locale: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  try {
    return new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    }).format(dt);
  } catch {
    return iso;
  }
}

function formatSavedTime(iso: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en-US", {
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

const AVATAR_TONES = [
  "bg-amber-100/90 text-amber-800",
  "bg-sky-100/90 text-sky-800",
  "bg-emerald-100/90 text-emerald-800",
  "bg-violet-100/90 text-violet-800",
  "bg-rose-100/90 text-rose-800",
  "bg-teal-100/90 text-teal-800",
] as const;

function avatarTone(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

function studentInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}

export function AttendanceWorkspace({
  institutionName,
  institutionNameBn,
  todayIso,
  years,
  classes,
  sectionsMap,
  canManage,
  canManageHolidays,
  canManageStaffAttendance,
  initialTab,
  initialYear,
  initialClassId,
  initialSection,
  initialDate,
  initialSheet,
  initialStaffSheet,
  initialWeeklyHolidays,
  initialHolidays,
}: {
  institutionName: string;
  institutionNameBn: string | null;
  todayIso: string;
  years: string[];
  classes: ClassOption[];
  sectionsMap: Record<string, string[]>;
  canManage: boolean;
  canManageHolidays: boolean;
  canManageStaffAttendance: boolean;
  initialTab: TabKey;
  initialYear: string;
  initialClassId: string;
  initialSection: string;
  initialDate: string;
  initialSheet: AttendanceSheetData;
  initialStaffSheet: StaffAttendanceSheetData | null;
  initialWeeklyHolidays: number[];
  initialHolidays: InstitutionHolidayItem[];
}) {
  const t = useT();
  const locale = useLocale();
  const isBn = locale === "bn";

  const [tab, setTab] = React.useState<TabKey>(initialTab);
  const [academicYear, setAcademicYear] = React.useState(initialYear);
  const [classId, setClassId] = React.useState(initialClassId);
  const [section, setSection] = React.useState(initialSection);
  const [date, setDate] = React.useState(initialDate);

  const [taken, setTaken] = React.useState(initialSheet.taken);
  const [savedAt, setSavedAt] = React.useState(initialSheet.savedAt);
  const [savedBy, setSavedBy] = React.useState(initialSheet.savedBy);
  const [students, setStudents] = React.useState<AttendanceStudentRow[]>(
    initialSheet.students,
  );
  const [dirty, setDirty] = React.useState(false);

  const [weeklyHolidays, setWeeklyHolidays] = React.useState<number[]>(
    initialWeeklyHolidays,
  );
  const [holidays, setHolidays] =
    React.useState<InstitutionHolidayItem[]>(initialHolidays);
  const [overrideHoliday, setOverrideHoliday] = React.useState(false);
  const [quickHolidayOpen, setQuickHolidayOpen] = React.useState(false);
  const [quickHolidayTitle, setQuickHolidayTitle] = React.useState("");
  const [quickHolidaySaving, setQuickHolidaySaving] = React.useState(false);

  const [reportRefreshKey, setReportRefreshKey] = React.useState(0);

  const [filter, setFilter] = React.useState<FilterKey>("ALL");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [absentRollInput, setAbsentRollInput] = React.useState("");

  const [loading, setLoading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const requestSeqRef = React.useRef(0);
  const dateInputRef = React.useRef<HTMLInputElement>(null);

  const availableSections = React.useMemo(() => {
    const list = sectionsMap[`${academicYear}::${classId}`];
    return list && list.length > 0 ? list : [""];
  }, [sectionsMap, academicYear, classId]);

  const dateHolidayInfo = React.useMemo(
    () => resolveDateHoliday(date, weeklyHolidays, holidays),
    [date, weeklyHolidays, holidays],
  );
  const dateIsHoliday = isDateHoliday(dateHolidayInfo);

  const syncUrl = React.useCallback(
    (next: {
      tab?: TabKey;
      year: string;
      classId: string;
      section: string;
      date: string;
    }) => {
      if (typeof window === "undefined") return;
      const params = new URLSearchParams();
      if (next.tab && next.tab !== "daily") params.set("tab", next.tab);
      params.set("date", next.date);
      params.set("year", next.year);
      if (next.classId) params.set("classId", next.classId);
      if (next.section) params.set("section", next.section);
      const url = `/attendance?${params.toString()}`;
      window.history.replaceState(null, "", url);
    },
    [],
  );

  const fetchSheet = React.useCallback(
    async (next: {
      year: string;
      classId: string;
      section: string;
      date: string;
      nextTab?: TabKey;
    }) => {
      syncUrl({
        tab: next.nextTab ?? tab,
        year: next.year,
        classId: next.classId,
        section: next.section,
        date: next.date,
      });
      setOverrideHoliday(false);
      setQuickHolidayOpen(false);
      if (!next.classId) {
        setStudents([]);
        setTaken(false);
        setSavedAt(null);
        setSavedBy(null);
        setDirty(false);
        return;
      }
      const seq = ++requestSeqRef.current;
      setLoading(true);
      try {
        const res = await getAttendanceSheet({
          academicYear: next.year,
          classId: next.classId,
          section: next.section,
          date: next.date,
        });
        if (seq !== requestSeqRef.current) return;
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        setStudents(res.data.students);
        setTaken(res.data.taken);
        setSavedAt(res.data.savedAt);
        setSavedBy(res.data.savedBy);
        setDirty(false);
        setFilter("ALL");
      } catch {
        if (seq === requestSeqRef.current) {
          toast.error(t("Could not load attendance sheet."));
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [syncUrl, tab, t],
  );

  function handleTabChange(nextTab: TabKey) {
    setTab(nextTab);
    syncUrl({ tab: nextTab, year: academicYear, classId, section, date });
  }

  function handleDateChange(nextDate: string) {
    if (!nextDate || nextDate === date) return;
    setDate(nextDate);
    void fetchSheet({ year: academicYear, classId, section, date: nextDate });
  }

  function handleYearChange(nextYear: string) {
    setAcademicYear(nextYear);
    const nextSections = sectionsMap[`${nextYear}::${classId}`] ?? [""];
    const nextSection = nextSections.includes(section)
      ? section
      : (nextSections[0] ?? "");
    setSection(nextSection);
    void fetchSheet({
      year: nextYear,
      classId,
      section: nextSection,
      date,
    });
  }

  function handleClassChange(nextClassId: string) {
    setClassId(nextClassId);
    const nextSections = sectionsMap[`${academicYear}::${nextClassId}`] ?? [""];
    const nextSection = nextSections.includes(section)
      ? section
      : (nextSections[0] ?? "");
    setSection(nextSection);
    void fetchSheet({
      year: academicYear,
      classId: nextClassId,
      section: nextSection,
      date,
    });
  }

  function handleSectionChange(rawValue: string) {
    const nextSection =
      rawValue === EMPTY_SECTION_SENTINEL ? "" : rawValue;
    setSection(nextSection);
    void fetchSheet({
      year: academicYear,
      classId,
      section: nextSection,
      date,
    });
  }

  function setStudentStatus(
    enrollmentId: string,
    status: AttendanceStatusValue,
  ) {
    if (!canManage) return;
    setStudents((prev) =>
      prev.map((row) =>
        row.enrollmentId === enrollmentId ? { ...row, status } : row,
      ),
    );
    setDirty(true);
  }

  function markAllPresent() {
    if (!canManage) return;
    setStudents((prev) =>
      prev.map((row) =>
        row.status === "PRESENT" ? row : { ...row, status: "PRESENT" },
      ),
    );
    setDirty(true);
  }

  function applyQuickAbsent(event: React.FormEvent) {
    event.preventDefault();
    if (!canManage) return;
    const rolls = parseRollTokens(absentRollInput);
    if (rolls.length === 0) {
      toast.error(t("Enter one or more roll numbers (e.g. 3, 7, 12)."));
      return;
    }

    const rollSet = new Set(rolls);
    const matchedRolls = new Set<number>();
    for (const row of students) {
      if (rollSet.has(row.rollNumber)) {
        matchedRolls.add(row.rollNumber);
      }
    }

    const missing = rolls.filter((r) => !matchedRolls.has(r));
    if (matchedRolls.size > 0) {
      setStudents((prev) =>
        prev.map((row) =>
          rollSet.has(row.rollNumber) ? { ...row, status: "ABSENT" } : row,
        ),
      );
      setDirty(true);
      setAbsentRollInput("");
      if (missing.length > 0) {
        toast.warning(
          t("Marked {count} absent. Roll not found: {rolls}", {
            count: matchedRolls.size,
            rolls: missing.map((r) => toLocalizedDigits(r, isBn)).join(", "),
          }),
        );
      } else {
        toast.success(
          t("Marked {count} student(s) absent.", { count: matchedRolls.size }),
        );
      }
    } else {
      toast.error(
        t("No matching roll numbers found: {rolls}", {
          rolls: missing.map((r) => toLocalizedDigits(r, isBn)).join(", "),
        }),
      );
    }
  }

  async function handleQuickMarkHoliday(event: React.FormEvent) {
    event.preventDefault();
    if (!canManageHolidays || quickHolidaySaving) return;
    const title = quickHolidayTitle.trim();
    if (title.length < 2) {
      toast.error(t("Enter a holiday name."));
      return;
    }
    setQuickHolidaySaving(true);
    try {
      const res = await createInstitutionHoliday({
        startDate: date,
        endDate: date,
        title,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setHolidays((prev) => [...prev, res.holiday]);
      setReportRefreshKey((k) => k + 1);
      setQuickHolidayTitle("");
      setQuickHolidayOpen(false);
      setOverrideHoliday(false);
      toast.success(t("Date marked as holiday."));
    } catch {
      toast.error(t("Could not add holiday."));
    } finally {
      setQuickHolidaySaving(false);
    }
  }

  async function handleSave() {
    if (!canManage || students.length === 0 || saving) return;
    setSaving(true);
    try {
      const res = await saveAttendanceSheet({
        academicYear,
        classId,
        section,
        date,
        entries: students.map((s) => ({
          enrollmentId: s.enrollmentId,
          status: s.status,
        })),
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setTaken(true);
      setSavedAt(res.savedAt);
      setSavedBy(res.savedBy);
      setDirty(false);
      setReportRefreshKey((k) => k + 1);
      toast.success(t("Attendance saved."));
    } catch {
      toast.error(t("Could not save attendance."));
    } finally {
      setSaving(false);
    }
  }

  const counts = React.useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    let leave = 0;
    for (const s of students) {
      if (s.status === "PRESENT") present += 1;
      else if (s.status === "ABSENT") absent += 1;
      else if (s.status === "LATE") late += 1;
      else if (s.status === "LEAVE") leave += 1;
    }
    return { total: students.length, present, absent, late, leave };
  }, [students]);

  const visibleStudents = React.useMemo(() => {
    const rawNeedle = searchQuery.trim().toLowerCase();
    const asciiNeedle = normalizeBanglaDigits(rawNeedle);
    return students.filter((row) => {
      if (filter !== "ALL" && row.status !== filter) return false;
      if (!rawNeedle) return true;
      const rollStr = String(row.rollNumber);
      return (
        rollStr.includes(asciiNeedle) ||
        row.name.toLowerCase().includes(rawNeedle) ||
        (row.nameBn ? row.nameBn.toLowerCase().includes(rawNeedle) : false)
      );
    });
  }, [students, filter, searchQuery]);

  const statusButtons: {
    value: AttendanceStatusValue;
    short: string;
    label: string;
    activeClass: string;
  }[] = React.useMemo(
    () => [
      {
        value: "PRESENT",
        short: isBn ? "উ" : "P",
        label: t("Present"),
        activeClass:
          "bg-emerald-50 text-emerald-700 font-bold ring-1 ring-emerald-200",
      },
      {
        value: "ABSENT",
        short: isBn ? "অ" : "A",
        label: t("Absent"),
        activeClass: "bg-red-600 text-white font-bold shadow-xs",
      },
      {
        value: "LATE",
        short: isBn ? "দে" : "L",
        label: t("Late"),
        activeClass: "bg-amber-500 text-white font-bold shadow-xs",
      },
      {
        value: "LEAVE",
        short: isBn ? "ছু" : "Lv",
        label: t("Leave"),
        activeClass: "bg-sky-600 text-white font-bold shadow-xs",
      },
    ],
    [isBn, t],
  );

  const selectedClassObj = classes.find((c) => c.id === classId);
  const hasNonPresent =
    counts.absent > 0 || counts.late > 0 || counts.leave > 0;

  const holidayTitleList = dateHolidayInfo.specialHolidays.map((h) =>
    isBn && h.titleBn ? h.titleBn : h.title,
  );
  const showHolidayLock = dateIsHoliday && !taken && !overrideHoliday;

  return (
    <div
      className={cn(
        "mx-auto flex w-full min-w-0 flex-col gap-4 pb-6 print:max-w-none print:gap-2 print:pb-0",
        tab === "report" ? "max-w-7xl" : "max-w-4xl",
      )}
    >
      <div className="print:hidden">
        <PageHeader
          title={t("Attendance")}
          description={t("Take daily student attendance by class and section.")}
          actions={
            years.length > 1 ? (
              <Select value={academicYear} onValueChange={handleYearChange}>
                <SelectTrigger
                  aria-label={t("Academic year")}
                  className="h-9 w-28 rounded-xl bg-white text-xs font-semibold"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {years.map((y) => (
                    <SelectItem key={y} value={y}>
                      {toLocalizedDigits(y, isBn)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : undefined
          }
        />
      </div>

      {/* Mode Tabs */}
      <div className="inline-flex w-fit flex-wrap items-center gap-1 rounded-2xl border border-border/80 bg-white p-1 shadow-2xs print:hidden">
        <button
          type="button"
          onClick={() => handleTabChange("daily")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition",
            tab === "daily"
              ? "bg-brand text-brand-foreground shadow-2xs"
              : "text-muted-foreground hover:bg-surface hover:text-foreground",
          )}
        >
          <ClipboardCheck className="size-3.5" />
          {canManageStaffAttendance
            ? t("Student Roll-Call")
            : t("Daily Roll-Call")}
        </button>
        {canManageStaffAttendance ? (
          <button
            type="button"
            onClick={() => handleTabChange("staff")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition",
              tab === "staff"
                ? "bg-brand text-brand-foreground shadow-2xs"
                : "text-muted-foreground hover:bg-surface hover:text-foreground",
            )}
          >
            <Briefcase className="size-3.5" />
            {t("Staff Roll-Call")}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => handleTabChange("report")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition",
            tab === "report"
              ? "bg-brand text-brand-foreground shadow-2xs"
              : "text-muted-foreground hover:bg-surface hover:text-foreground",
          )}
        >
          <BarChart3 className="size-3.5" />
          {t("Monthly Report")}
        </button>
        <button
          type="button"
          onClick={() => handleTabChange("holidays")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition",
            tab === "holidays"
              ? "bg-brand text-brand-foreground shadow-2xs"
              : "text-muted-foreground hover:bg-surface hover:text-foreground",
          )}
        >
          <CalendarOff className="size-3.5" />
          {t("Holidays")}
        </button>
      </div>

      {tab === "staff" && canManageStaffAttendance ? (
        <StaffAttendanceTab
          todayIso={todayIso}
          date={date}
          onDateChange={(nextDate) => {
            setDate(nextDate);
            syncUrl({
              tab: "staff",
              year: academicYear,
              classId,
              section,
              date: nextDate,
            });
          }}
          weeklyHolidays={weeklyHolidays}
          holidays={holidays}
          canManageHolidays={canManageHolidays}
          onHolidayCreated={(holiday) => {
            setHolidays((prev) => [...prev, holiday]);
            setReportRefreshKey((k) => k + 1);
          }}
          onOpenHolidaysTab={() => handleTabChange("holidays")}
          onSaved={() => setReportRefreshKey((k) => k + 1)}
          initialSheet={initialStaffSheet}
        />
      ) : tab === "report" ? (
        <AttendanceReportTab
          institutionName={institutionName}
          institutionNameBn={institutionNameBn}
          academicYear={academicYear}
          classId={classId}
          section={section}
          classes={classes}
          availableSections={availableSections}
          onClassChange={handleClassChange}
          onSectionChange={handleSectionChange}
          initialYearMonth={date.slice(0, 7)}
          refreshKey={reportRefreshKey}
          canManageStaffAttendance={canManageStaffAttendance}
        />
      ) : tab === "holidays" ? (
        <AttendanceHolidaysTab
          todayIso={todayIso}
          canManageHolidays={canManageHolidays}
          weeklyHolidays={weeklyHolidays}
          holidays={holidays}
          onWeeklyHolidaysUpdated={(days) => {
            setWeeklyHolidays(days);
            setReportRefreshKey((k) => k + 1);
          }}
          onHolidayCreated={(holiday) => {
            setHolidays((prev) => [...prev, holiday]);
            setReportRefreshKey((k) => k + 1);
          }}
          onHolidayDeleted={(id) => {
            setHolidays((prev) => prev.filter((h) => h.id !== id));
            setReportRefreshKey((k) => k + 1);
          }}
        />
      ) : (
        <>
          {/* Top Selector Card (Date Navigator + Class & Section) */}
          <div className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-white p-3.5 shadow-2xs sm:p-4">
            {/* Date navigator bar */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-surface/40 px-1.5 py-1">
              <button
                type="button"
                onClick={() => handleDateChange(shiftIsoDate(date, -1))}
                aria-label={t("Previous day")}
                className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-white hover:text-foreground hover:shadow-2xs"
              >
                <ChevronLeft className="size-4" />
              </button>

              <div className="relative flex min-w-0 flex-1 items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const el = dateInputRef.current;
                    if (!el) return;
                    if (typeof el.showPicker === "function") {
                      try {
                        el.showPicker();
                        return;
                      } catch {
                        // Fallback below
                      }
                    }
                    el.focus();
                    el.click();
                  }}
                  className="inline-flex max-w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-foreground transition hover:bg-white"
                >
                  <Calendar className="size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">
                    {formatAttendanceDate(date, locale)}
                  </span>
                </button>
                <input
                  ref={dateInputRef}
                  type="date"
                  value={date}
                  onChange={(e) => handleDateChange(e.target.value)}
                  aria-label={t("Select date")}
                  className="pointer-events-none absolute inset-0 opacity-0"
                  tabIndex={-1}
                />
                {dateIsHoliday ? (
                  <span className="shrink-0 rounded-full bg-violet-100 px-2.5 py-0.5 text-[11px] font-semibold text-violet-800">
                    {t("Holiday")}
                  </span>
                ) : null}
                {date !== todayIso ? (
                  <button
                    type="button"
                    onClick={() => handleDateChange(todayIso)}
                    className="shrink-0 rounded-full bg-brand/10 px-2.5 py-0.5 text-[11px] font-semibold text-brand transition hover:bg-brand/15"
                  >
                    {t("Today")}
                  </button>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => handleDateChange(shiftIsoDate(date, 1))}
                aria-label={t("Next day")}
                className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-white hover:text-foreground hover:shadow-2xs"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>

            {/* Class & Section selectors */}
            <div className="grid grid-cols-2 gap-3">
              <Select value={classId} onValueChange={handleClassChange}>
                <SelectTrigger
                  aria-label={t("Class")}
                  className="h-10 rounded-xl bg-white text-sm font-medium"
                >
                  <SelectValue placeholder={t("Select class")} />
                </SelectTrigger>
                <SelectContent>
                  {classes.map((cls) => (
                    <SelectItem key={cls.id} value={cls.id}>
                      {isBn ? cls.nameBn : cls.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={section === "" ? EMPTY_SECTION_SENTINEL : section}
                onValueChange={handleSectionChange}
              >
                <SelectTrigger
                  aria-label={t("Section")}
                  className="h-10 rounded-xl bg-white text-sm font-medium"
                >
                  <SelectValue placeholder={t("Section")} />
                </SelectTrigger>
                <SelectContent>
                  {availableSections.map((sec) => (
                    <SelectItem
                      key={sec || EMPTY_SECTION_SENTINEL}
                      value={sec === "" ? EMPTY_SECTION_SENTINEL : sec}
                    >
                      {sec || t("General / No section")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Holiday Screen (when date is a weekly or special holiday and not overridden/taken) */}
          {showHolidayLock ? (
            <div className="flex flex-col items-center gap-4 rounded-2xl border border-violet-200/90 bg-gradient-to-b from-violet-50/70 to-white px-6 py-12 text-center shadow-2xs">
              <div className="flex size-14 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
                <CalendarOff className="size-7" />
              </div>
              <div className="max-w-md space-y-1.5">
                <h2 className="text-lg font-bold text-foreground">
                  {holidayTitleList.length > 0
                    ? holidayTitleList.join(" · ")
                    : `${t("Weekly Holiday")} — ${weekdayLabel(dateHolidayInfo.weekday, isBn)}`}
                </h2>
                {holidayTitleList.length > 0 &&
                dateHolidayInfo.isWeeklyHoliday ? (
                  <p className="text-xs font-medium text-violet-700">
                    {t("Weekly Holiday")} —{" "}
                    {weekdayLabel(dateHolidayInfo.weekday, isBn)}
                  </p>
                ) : null}
                <p className="text-sm text-muted-foreground">
                  {t("Attendance is marked as Holiday for this date.")}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {canManage && students.length > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setOverrideHoliday(true)}
                    className="rounded-xl"
                  >
                    {t("Take attendance anyway (Special class)")}
                  </Button>
                ) : null}
                {canManageHolidays ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleTabChange("holidays")}
                    className="rounded-xl text-violet-700 hover:bg-violet-50 hover:text-violet-900"
                  >
                    {t("Manage holidays")}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : (
            /* Main Roll-Call Card */
            <div className="flex flex-col overflow-hidden rounded-2xl border border-border/80 bg-white shadow-2xs">
              {/* Holiday ribbon if taken/overridden on a holiday */}
              {dateIsHoliday ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-violet-200/80 bg-violet-50/80 px-4 py-2 text-xs text-violet-900">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <CalendarOff className="size-3.5 shrink-0" />
                    {holidayTitleList.length > 0
                      ? `${t("Holiday")}: ${holidayTitleList.join(" · ")}`
                      : `${t("Weekly Holiday")} (${weekdayLabel(dateHolidayInfo.weekday, isBn)})`}
                  </span>
                  {!taken ? (
                    <button
                      type="button"
                      onClick={() => setOverrideHoliday(false)}
                      className="font-semibold underline underline-offset-2"
                    >
                      {t("Keep as holiday")}
                    </button>
                  ) : null}
                </div>
              ) : null}

              {/* Card Controls Header */}
              <div className="flex flex-col gap-3 border-b border-border/70 p-4">
                {/* Status Indicator Line */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                    {taken ? (
                      <span className="inline-flex items-center gap-1.5 text-emerald-700">
                        <CheckCircle2 className="size-4 shrink-0" />
                        <span>{t("Attendance taken")}</span>
                        {savedAt ? (
                          <span className="font-normal text-muted-foreground">
                            · {formatSavedTime(savedAt, locale)}
                            {savedBy ? ` · ${savedBy}` : ""}
                          </span>
                        ) : null}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-amber-800">
                        <Clock className="size-4 shrink-0" />
                        <span>{t("Attendance not taken yet")}</span>
                      </span>
                    )}
                    {dirty ? (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                        {t("Unsaved changes")}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {canManage && hasNonPresent ? (
                      <button
                        type="button"
                        onClick={markAllPresent}
                        className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition hover:text-foreground"
                      >
                        <RotateCcw className="size-3.5" />
                        {t("Mark all present")}
                      </button>
                    ) : null}
                    {canManageHolidays && !dateIsHoliday ? (
                      <button
                        type="button"
                        onClick={() => setQuickHolidayOpen((v) => !v)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-violet-700 transition hover:text-violet-900"
                      >
                        <CalendarOff className="size-3.5" />
                        {t("Mark as holiday")}
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Inline Quick Holiday Form */}
                {quickHolidayOpen && canManageHolidays && !dateIsHoliday ? (
                  <form
                    onSubmit={handleQuickMarkHoliday}
                    className="flex flex-wrap items-center gap-2 rounded-xl border border-violet-200/80 bg-violet-50/60 p-2.5"
                  >
                    <Input
                      value={quickHolidayTitle}
                      onChange={(e) => setQuickHolidayTitle(e.target.value)}
                      placeholder={t(
                        "Holiday reason (e.g. Rainy day, National holiday)",
                      )}
                      className="h-9 min-w-48 flex-1 rounded-lg bg-white text-xs"
                      required
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={quickHolidaySaving}
                      className="h-9 rounded-lg bg-violet-700 text-white hover:bg-violet-800"
                    >
                      {quickHolidaySaving ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <CalendarOff className="size-3.5" />
                      )}
                      {t("Set holiday")}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setQuickHolidayOpen(false)}
                      className="h-9 rounded-lg"
                    >
                      {t("Cancel")}
                    </Button>
                  </form>
                ) : null}

                {/* Quick Absent by Roll Bar */}
                {canManage && students.length > 0 ? (
                  <form
                    onSubmit={applyQuickAbsent}
                    className="flex items-center gap-2"
                  >
                    <Input
                      value={absentRollInput}
                      onChange={(e) => setAbsentRollInput(e.target.value)}
                      placeholder={t("Who is absent? Enter rolls: 3, 7, 12")}
                      aria-label={t("Who is absent? Enter rolls: 3, 7, 12")}
                      className="h-10 flex-1 rounded-xl bg-white text-sm"
                    />
                    <Button
                      type="submit"
                      variant="outline"
                      disabled={!absentRollInput.trim()}
                      className="h-10 shrink-0 rounded-xl border-border/90 px-4 text-sm font-semibold hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                    >
                      {t("Absent")}
                    </Button>
                  </form>
                ) : null}

                {/* Filter / Summary Pills */}
                <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setFilter("ALL")}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold transition tabular-nums",
                      filter === "ALL"
                        ? "bg-foreground/10 text-foreground"
                        : "text-muted-foreground hover:bg-surface",
                    )}
                  >
                    <span>{t("All")}</span>
                    <span>{toLocalizedDigits(counts.total, isBn)}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setFilter((cur) =>
                        cur === "PRESENT" ? "ALL" : "PRESENT",
                      )
                    }
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold transition tabular-nums",
                      filter === "PRESENT"
                        ? "bg-emerald-100 text-emerald-900"
                        : "text-foreground/85 hover:bg-surface",
                    )}
                  >
                    <span className="size-2 rounded-full bg-emerald-500" />
                    <span>{t("Present")}</span>
                    <span>{toLocalizedDigits(counts.present, isBn)}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setFilter((cur) => (cur === "ABSENT" ? "ALL" : "ABSENT"))
                    }
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold transition tabular-nums",
                      filter === "ABSENT"
                        ? "bg-red-100 text-red-900"
                        : "text-foreground/85 hover:bg-surface",
                    )}
                  >
                    <span className="size-2 rounded-full bg-red-600" />
                    <span>{t("Absent")}</span>
                    <span>{toLocalizedDigits(counts.absent, isBn)}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setFilter((cur) => (cur === "LATE" ? "ALL" : "LATE"))
                    }
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold transition tabular-nums",
                      filter === "LATE"
                        ? "bg-amber-100 text-amber-900"
                        : "text-foreground/85 hover:bg-surface",
                    )}
                  >
                    <span className="size-2 rounded-full bg-amber-500" />
                    <span>{t("Late")}</span>
                    <span>{toLocalizedDigits(counts.late, isBn)}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setFilter((cur) => (cur === "LEAVE" ? "ALL" : "LEAVE"))
                    }
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold transition tabular-nums",
                      filter === "LEAVE"
                        ? "bg-sky-100 text-sky-900"
                        : "text-foreground/85 hover:bg-surface",
                    )}
                  >
                    <span className="size-2 rounded-full bg-sky-500" />
                    <span>{t("Leave")}</span>
                    <span>{toLocalizedDigits(counts.leave, isBn)}</span>
                  </button>
                </div>

                {/* Search Input */}
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t("Search by name or roll")}
                    aria-label={t("Search by name or roll")}
                    className="h-10 rounded-xl bg-surface/35 pr-9 pl-10 text-sm"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      aria-label={t("Clear")}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:text-foreground"
                    >
                      <X className="size-3.5" />
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Student List */}
              <div className="relative min-h-[220px]">
                {loading ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
                    <Loader2 className="size-5 animate-spin text-brand" />
                    <span>{t("Loading students…")}</span>
                  </div>
                ) : students.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
                    <div className="flex size-12 items-center justify-center rounded-full bg-surface text-muted-foreground">
                      <Users className="size-6" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-foreground">
                        {t("No students found in this class and section.")}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {selectedClassObj
                          ? t("Add students under Students for {class} first.", {
                              class: isBn
                                ? selectedClassObj.nameBn
                                : selectedClassObj.name,
                            })
                          : t("Enroll students first to take daily attendance.")}
                      </p>
                    </div>
                    <Button asChild variant="outline" size="sm">
                      <Link href="/students">
                        <UserPlus className="size-4" />
                        {t("Manage students")}
                      </Link>
                    </Button>
                  </div>
                ) : visibleStudents.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center text-sm text-muted-foreground">
                    <p>{t("No students match your filter.")}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setFilter("ALL");
                        setSearchQuery("");
                      }}
                      className="text-xs font-semibold text-brand hover:underline"
                    >
                      {t("Clear filters")}
                    </button>
                  </div>
                ) : (
                  <ul className="divide-y divide-border/60">
                    {visibleStudents.map((row) => {
                      const primaryName = isBn
                        ? row.nameBn || row.name
                        : row.name;
                      const secondaryName = isBn
                        ? row.nameBn
                          ? row.name
                          : null
                        : row.nameBn || null;

                      const rowTint =
                        row.status === "ABSENT"
                          ? "bg-rose-50/75"
                          : row.status === "LATE"
                            ? "bg-amber-50/65"
                            : row.status === "LEAVE"
                              ? "bg-sky-50/65"
                              : "bg-white hover:bg-surface/30";

                      return (
                        <li
                          key={row.enrollmentId}
                          className={cn(
                            "flex items-center justify-between gap-2.5 px-3.5 py-3 transition-colors sm:gap-4 sm:px-4",
                            rowTint,
                          )}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
                            <span className="w-7 shrink-0 text-center text-sm font-bold text-foreground tabular-nums">
                              {toLocalizedDigits(row.rollNumber, isBn)}
                            </span>

                            {row.photoUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={row.photoUrl}
                                alt={primaryName}
                                className="size-9 shrink-0 rounded-full border border-border/60 object-cover"
                              />
                            ) : (
                              <div
                                className={cn(
                                  "flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold tracking-tight select-none",
                                  avatarTone(row.studentId),
                                )}
                                aria-hidden="true"
                              >
                                {studentInitials(row.name)}
                              </div>
                            )}

                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-foreground">
                                {primaryName}
                              </p>
                              {secondaryName ? (
                                <p className="truncate text-xs text-muted-foreground">
                                  {secondaryName}
                                </p>
                              ) : null}
                            </div>
                          </div>

                          {/* 4-option segmented status toggle */}
                          <div
                            role="group"
                            aria-label={`${primaryName} — ${t("Attendance")}`}
                            className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-border/80 bg-white p-0.5 shadow-2xs"
                          >
                            {statusButtons.map((btn) => {
                              const active = row.status === btn.value;
                              return (
                                <button
                                  key={btn.value}
                                  type="button"
                                  disabled={!canManage}
                                  aria-pressed={active}
                                  title={btn.label}
                                  onClick={() =>
                                    setStudentStatus(
                                      row.enrollmentId,
                                      btn.value,
                                    )
                                  }
                                  className={cn(
                                    "flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-xs font-medium transition select-none sm:min-w-9",
                                    active
                                      ? btn.activeClass
                                      : "text-muted-foreground hover:bg-surface hover:text-foreground",
                                    !canManage && "cursor-default",
                                  )}
                                >
                                  {btn.short}
                                </button>
                              );
                            })}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Sticky Bottom Save Bar */}
              {students.length > 0 ? (
                <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-white/95 px-4 py-3 shadow-[0_-4px_14px_rgba(0,0,0,0.04)] backdrop-blur">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm tabular-nums">
                    <span className="font-semibold text-foreground">
                      {t("Present#attendanceFooter")}{" "}
                      <span className="font-bold">
                        {toLocalizedDigits(counts.present, isBn)}/
                        {toLocalizedDigits(counts.total, isBn)}
                      </span>
                    </span>
                    <span className="text-muted-foreground">·</span>
                    <span
                      className={cn(
                        "font-semibold",
                        counts.absent > 0
                          ? "text-red-600"
                          : "text-muted-foreground",
                      )}
                    >
                      {t("Absent#attendanceFooter")}{" "}
                      {toLocalizedDigits(counts.absent, isBn)}
                    </span>
                    {counts.late > 0 ? (
                      <>
                        <span className="text-muted-foreground">·</span>
                        <span className="font-semibold text-amber-600">
                          {t("Late")} {toLocalizedDigits(counts.late, isBn)}
                        </span>
                      </>
                    ) : null}
                    {counts.leave > 0 ? (
                      <>
                        <span className="text-muted-foreground">·</span>
                        <span className="font-semibold text-sky-600">
                          {t("Leave")} {toLocalizedDigits(counts.leave, isBn)}
                        </span>
                      </>
                    ) : null}
                  </div>

                  {canManage ? (
                    <Button
                      type="button"
                      variant="brand"
                      onClick={handleSave}
                      disabled={saving || loading}
                      className="h-10 rounded-xl px-5 text-sm font-semibold shadow-xs"
                    >
                      {saving ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Check className="size-4" />
                      )}
                      {saving ? t("Saving…") : t("Save Attendance")}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}
        </>
      )}
    </div>
  );
}
