"use client";

import * as React from "react";
import {
  Briefcase,
  ChevronLeft,
  ChevronRight,
  Download,
  GraduationCap,
  Languages,
  Loader2,
  Printer,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLocale, useT } from "@/i18n/client";
import { makeTranslate } from "@/i18n/translate";
import { WEEKDAYS, weekdayLabel } from "@/lib/attendance-holidays";
import {
  getMonthlyAttendanceReport,
  getMonthlyStaffAttendanceReport,
} from "@/lib/attendance-actions";
import type {
  AttendanceStatusValue,
  MonthlyAttendanceReportData,
  MonthlyStaffAttendanceReportData,
} from "@/lib/attendance-queries";
import { STAFF_CATEGORY_META } from "@/lib/staff-types";
import { cn } from "@/lib/utils";

type ClassOption = {
  id: string;
  name: string;
  nameBn: string;
  level: number;
};

const EMPTY_SECTION_SENTINEL = "__DEFAULT__";
const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

function toLocalizedDigits(value: number | string, isBn: boolean): string {
  const s = String(value);
  if (!isBn) return s;
  return s.replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function shiftYearMonth(ym: string, deltaMonths: number): string {
  const [y, m] = ym.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${String(dt.getUTCFullYear()).padStart(4, "0")}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

function formatYearMonth(ym: string, locale: string): string {
  const [y, m] = ym.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 15, 12, 0, 0));
  try {
    return new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en-US", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(dt);
  } catch {
    return ym;
  }
}

function shortWeekday(day: number, isBn: boolean): string {
  const found = WEEKDAYS.find((w) => w.day === day);
  if (!found) return "";
  return isBn ? found.shortBn.slice(0, 2) : found.shortEn.slice(0, 2);
}

function statusCode(status: AttendanceStatusValue, isBn: boolean): string {
  if (status === "PRESENT") return isBn ? "উ" : "P";
  if (status === "ABSENT") return isBn ? "অ" : "A";
  if (status === "LATE") return isBn ? "দে" : "L";
  return isBn ? "ছু" : "Lv";
}

function csvEscape(val: string | number): string {
  const s = String(val);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function AttendanceReportTab({
  institutionName,
  institutionNameBn,
  academicYear,
  classId,
  section,
  classes,
  availableSections,
  onClassChange,
  onSectionChange,
  initialYearMonth,
  refreshKey,
  canManageStaffAttendance,
}: {
  institutionName: string;
  institutionNameBn: string | null;
  academicYear: string;
  classId: string;
  section: string;
  classes: ClassOption[];
  availableSections: string[];
  onClassChange: (nextClassId: string) => void;
  onSectionChange: (rawValue: string) => void;
  initialYearMonth: string;
  refreshKey: number;
  canManageStaffAttendance: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const isBn = locale === "bn";

  const [reportLang, setReportLang] = React.useState<"en" | "bn">(
    locale === "bn" ? "bn" : "en",
  );
  const tr = React.useMemo(() => makeTranslate(reportLang), [reportLang]);
  const isReportBn = reportLang === "bn";

  const [reportTarget, setReportTarget] = React.useState<"students" | "staff">(
    "students",
  );
  const [yearMonth, setYearMonth] = React.useState(initialYearMonth);
  const [report, setReport] =
    React.useState<MonthlyAttendanceReportData | null>(null);
  const [staffReport, setStaffReport] =
    React.useState<MonthlyStaffAttendanceReportData | null>(null);
  const [loading, setLoading] = React.useState(false);

  const effectiveTarget = canManageStaffAttendance ? reportTarget : "students";

  React.useEffect(() => {
    let cancelled = false;
    if (effectiveTarget === "staff") {
      setLoading(true);
      getMonthlyStaffAttendanceReport({ yearMonth })
        .then((res) => {
          if (cancelled) return;
          if (!res.ok) {
            toast.error(res.error);
            return;
          }
          setStaffReport(res.data);
        })
        .catch(() => {
          if (!cancelled) toast.error(t("Could not load attendance report."));
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }

    if (!classId) {
      setReport(null);
      return;
    }
    setLoading(true);
    getMonthlyAttendanceReport({
      academicYear,
      classId,
      section,
      yearMonth,
    })
      .then((res) => {
        if (cancelled) return;
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        setReport(res.data);
      })
      .catch(() => {
        if (!cancelled) toast.error(t("Could not load attendance report."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveTarget, academicYear, classId, section, yearMonth, refreshKey, t]);

  const selectedClass = classes.find((c) => c.id === classId);
  const reportClassLabel = selectedClass
    ? isReportBn
      ? selectedClass.nameBn
      : selectedClass.name
    : "";

  function handleExportCsv() {
    if (effectiveTarget === "staff") {
      if (!staffReport || staffReport.staff.length === 0) return;
      const headers = [
        tr("Employee ID"),
        tr("Staff member"),
        tr("Category"),
        ...staffReport.days.map((d) => toLocalizedDigits(d.day, isReportBn)),
        tr("Present"),
        tr("Absent"),
        tr("Late"),
        tr("Leave"),
        "%",
      ];
      const rows = staffReport.staff.map((stf) => {
        const displayName = isReportBn ? stf.nameBn || stf.name : stf.name;
        const catMeta = STAFF_CATEGORY_META[stf.category];
        const dayCells = staffReport.days.map((d) => {
          const entry = stf.byDay[d.day];
          if (entry) {
            const code = statusCode(entry.status, isReportBn);
            if (entry.inTime || entry.outTime) {
              const range = `${entry.inTime ?? ""}-${entry.outTime ?? ""}`;
              return `${code} (${toLocalizedDigits(range, isReportBn)})`;
            }
            return code;
          }
          if (d.isWeeklyHoliday || d.holidayTitle) {
            return isReportBn ? "ব" : "H";
          }
          return "";
        });
        return [
          stf.employeeCode,
          displayName,
          isReportBn ? catMeta.labelBn : catMeta.labelEn,
          ...dayCells,
          toLocalizedDigits(stf.present, isReportBn),
          toLocalizedDigits(stf.absent, isReportBn),
          toLocalizedDigits(stf.late, isReportBn),
          toLocalizedDigits(stf.leave, isReportBn),
          stf.attendancePct !== null
            ? `${toLocalizedDigits(stf.attendancePct, isReportBn)}%`
            : "",
        ];
      });
      const csv =
        "\uFEFF" +
        [headers, ...rows]
          .map((r) => r.map(csvEscape).join(","))
          .join("\r\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `staff-attendance-${staffReport.yearMonth}-${reportLang}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    if (!report || report.students.length === 0) return;
    const headers = [
      tr("Roll"),
      tr("Student Name"),
      ...report.days.map((d) => toLocalizedDigits(d.day, isReportBn)),
      tr("Present"),
      tr("Absent"),
      tr("Late"),
      tr("Leave"),
      "%",
    ];
    const rows = report.students.map((stu) => {
      const displayName = isReportBn ? stu.nameBn || stu.name : stu.name;
      const dayCells = report.days.map((d) => {
        const st = stu.byDay[d.day];
        if (st) return statusCode(st, isReportBn);
        if (d.isWeeklyHoliday || d.holidayTitle) {
          return isReportBn ? "ব" : "H";
        }
        return "";
      });
      return [
        toLocalizedDigits(stu.rollNumber, isReportBn),
        displayName,
        ...dayCells,
        toLocalizedDigits(stu.present, isReportBn),
        toLocalizedDigits(stu.absent, isReportBn),
        toLocalizedDigits(stu.late, isReportBn),
        toLocalizedDigits(stu.leave, isReportBn),
        stu.attendancePct !== null
          ? `${toLocalizedDigits(stu.attendancePct, isReportBn)}%`
          : "",
      ];
    });

    const csv =
      "\uFEFF" +
      [headers, ...rows]
        .map((r) => r.map(csvEscape).join(","))
        .join("\r\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeClass = (selectedClass?.name || "class")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-");
    const safeSec = section
      ? `-${section.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`
      : "";
    a.href = url;
    a.download = `attendance-${safeClass}${safeSec}-${report.yearMonth}-${reportLang}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-4 print:gap-2">
      <style>{`
        @media print {
          @page { size: A4 landscape; margin: 7mm; }
          body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .attendance-register-table { width: 100% !important; table-layout: fixed !important; border-collapse: collapse !important; }
          .attendance-register-table thead { display: table-header-group; }
          .attendance-register-table tr { break-inside: avoid; page-break-inside: avoid; }
          .attendance-register-table th,
          .attendance-register-table td { border: 1px solid #d4d4d8 !important; }
        }
      `}</style>

      {/* Controls Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-white p-3.5 shadow-2xs sm:p-4 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Month Navigator + Target Switcher */}
          <div className="flex flex-wrap items-center gap-2">
            {canManageStaffAttendance ? (
              <div className="inline-flex items-center gap-0.5 rounded-xl border border-border/80 bg-surface/50 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setReportTarget("students")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold transition",
                    effectiveTarget === "students"
                      ? "bg-white text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <GraduationCap className="size-3.5" />
                  {t("Students")}
                </button>
                <button
                  type="button"
                  onClick={() => setReportTarget("staff")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold transition",
                    effectiveTarget === "staff"
                      ? "bg-white text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Briefcase className="size-3.5" />
                  {t("Staff")}
                </button>
              </div>
            ) : null}

            <div className="flex items-center gap-1.5 rounded-xl border border-border/80 bg-surface/40 px-1.5 py-1">
              <button
                type="button"
                onClick={() => setYearMonth((cur) => shiftYearMonth(cur, -1))}
                aria-label={t("Previous month")}
                className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-white hover:text-foreground"
              >
                <ChevronLeft className="size-4" />
              </button>
              <span className="min-w-36 px-2 text-center text-sm font-semibold text-foreground">
                {formatYearMonth(yearMonth, locale)}
              </span>
              <button
                type="button"
                onClick={() => setYearMonth((cur) => shiftYearMonth(cur, 1))}
                aria-label={t("Next month")}
                className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-white hover:text-foreground"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label={t("Print & export language")}
              title={t("Print & export language")}
              className="inline-flex items-center gap-0.5 rounded-xl border border-border/80 bg-surface/50 p-0.5 text-xs"
            >
              <span className="flex items-center pl-2 pr-1 text-muted-foreground">
                <Languages className="size-3.5" />
              </span>
              <button
                type="button"
                aria-pressed={reportLang === "en"}
                onClick={() => setReportLang("en")}
                className={cn(
                  "rounded-lg px-2.5 py-1.5 font-semibold transition",
                  reportLang === "en"
                    ? "bg-white text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                English
              </button>
              <button
                type="button"
                aria-pressed={reportLang === "bn"}
                onClick={() => setReportLang("bn")}
                className={cn(
                  "rounded-lg px-2.5 py-1.5 font-semibold transition",
                  reportLang === "bn"
                    ? "bg-white text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                বাংলা
              </button>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              disabled={
                effectiveTarget === "staff"
                  ? !staffReport || staffReport.staff.length === 0
                  : !report || report.students.length === 0
              }
              className="rounded-xl"
            >
              <Download className="size-4" />
              {t("Export CSV")}
            </Button>
            <Button
              type="button"
              variant="brand"
              size="sm"
              onClick={() => window.print()}
              disabled={
                effectiveTarget === "staff"
                  ? !staffReport || staffReport.staff.length === 0
                  : !report || report.students.length === 0
              }
              className="rounded-xl"
            >
              <Printer className="size-4" />
              {t("Print Register")}
            </Button>
          </div>
        </div>

        {effectiveTarget === "students" ? (
          <div className="grid grid-cols-2 gap-3">
            <Select value={classId} onValueChange={onClassChange}>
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
              onValueChange={onSectionChange}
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
        ) : null}
      </div>

      {/* Print-only Header */}
      <div className="hidden print:mb-1 print:block print:text-center">
        <h1 className="text-base font-bold leading-tight">
          {isReportBn && institutionNameBn
            ? institutionNameBn
            : institutionName}
        </h1>
        <p className="text-xs font-medium text-muted-foreground">
          {effectiveTarget === "staff"
            ? `${tr("Monthly Staff Attendance Register")} · ${formatYearMonth(yearMonth, reportLang)}`
            : `${tr("Monthly Attendance Register")} — ${reportClassLabel}${section ? ` (${section})` : ""} · ${formatYearMonth(yearMonth, reportLang)}`}
        </p>
      </div>

      {/* Summary KPI Cards */}
      {(effectiveTarget === "staff" ? staffReport : report) ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 print:grid-cols-4 print:gap-2">
          <div className="rounded-2xl border border-border/80 bg-white p-3.5 shadow-2xs print:rounded-lg print:px-3 print:py-1.5 print:shadow-none">
            <div className="text-xs text-muted-foreground print:text-[10px]">
              {effectiveTarget === "staff"
                ? tr("Total Staff")
                : tr("Total Students")}
            </div>
            <div className="mt-1 text-xl font-bold tabular-nums print:mt-0 print:text-sm">
              {toLocalizedDigits(
                effectiveTarget === "staff"
                  ? (staffReport?.summary.totalStaff ?? 0)
                  : (report?.summary.totalStudents ?? 0),
                isReportBn,
              )}
            </div>
          </div>
          <div className="rounded-2xl border border-border/80 bg-white p-3.5 shadow-2xs print:rounded-lg print:px-3 print:py-1.5 print:shadow-none">
            <div className="text-xs text-muted-foreground print:text-[10px]">
              {tr("Days Recorded")}
            </div>
            <div className="mt-1 text-xl font-bold tabular-nums text-emerald-700 print:mt-0 print:text-sm">
              {toLocalizedDigits(
                effectiveTarget === "staff"
                  ? (staffReport?.summary.takenDays ?? 0)
                  : (report?.summary.takenDays ?? 0),
                isReportBn,
              )}
            </div>
          </div>
          <div className="rounded-2xl border border-border/80 bg-white p-3.5 shadow-2xs print:rounded-lg print:px-3 print:py-1.5 print:shadow-none">
            <div className="text-xs text-muted-foreground print:text-[10px]">
              {tr("Holidays")}
            </div>
            <div className="mt-1 text-xl font-bold tabular-nums text-violet-700 print:mt-0 print:text-sm">
              {toLocalizedDigits(
                effectiveTarget === "staff"
                  ? (staffReport?.summary.holidayDays ?? 0)
                  : (report?.summary.holidayDays ?? 0),
                isReportBn,
              )}
            </div>
          </div>
          <div className="rounded-2xl border border-border/80 bg-white p-3.5 shadow-2xs print:rounded-lg print:px-3 print:py-1.5 print:shadow-none">
            <div className="text-xs text-muted-foreground print:text-[10px]">
              {tr("Average Attendance")}
            </div>
            <div className="mt-1 text-xl font-bold tabular-nums text-brand print:mt-0 print:text-sm">
              {(() => {
                const avg =
                  effectiveTarget === "staff"
                    ? staffReport?.summary.averagePct
                    : report?.summary.averagePct;
                return avg !== null && avg !== undefined
                  ? `${toLocalizedDigits(avg, isReportBn)}%`
                  : "—";
              })()}
            </div>
          </div>
        </div>
      ) : null}

      {/* Monthly Register Table */}
      <div className="overflow-hidden rounded-2xl border border-border/80 bg-white shadow-2xs print:overflow-visible print:rounded-none print:border-0 print:shadow-none">
        {loading ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Loader2 className="size-5 animate-spin text-brand" />
            <span>{t("Loading report…")}</span>
          </div>
        ) : effectiveTarget === "staff" ? (
          !staffReport || staffReport.staff.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center text-sm text-muted-foreground">
              <Briefcase className="size-8 opacity-40" />
              <p>{t("No active staff members found.")}</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-border/70 bg-surface/40 px-4 py-2.5 text-[11px] font-medium text-muted-foreground print:border-0 print:bg-transparent print:px-0 print:py-1 print:text-[9.5px]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-flex size-5 items-center justify-center rounded bg-emerald-50 font-bold text-emerald-700 print:size-4 print:text-[9px]">
                    {isReportBn ? "উ" : "P"}
                  </span>
                  {tr("Present")}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-flex size-5 items-center justify-center rounded bg-red-100 font-bold text-red-700 print:size-4 print:text-[9px]">
                    {isReportBn ? "অ" : "A"}
                  </span>
                  {tr("Absent")}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-flex size-5 items-center justify-center rounded bg-amber-100 font-bold text-amber-800 print:size-4 print:text-[9px]">
                    {isReportBn ? "দে" : "L"}
                  </span>
                  {tr("Late")}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-flex size-5 items-center justify-center rounded bg-sky-100 font-bold text-sky-800 print:size-4 print:text-[9px]">
                    {isReportBn ? "ছু" : "Lv"}
                  </span>
                  {tr("Leave")}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-flex size-5 items-center justify-center rounded bg-violet-100 font-bold text-violet-700 print:size-4 print:text-[9px]">
                    {isReportBn ? "ব" : "H"}
                  </span>
                  {tr("Holiday")}
                </span>
              </div>

              <div className="overflow-x-auto print:overflow-visible">
                <table className="attendance-register-table w-full border-collapse text-xs print:text-[9px]">
                  <thead>
                    <tr className="border-b border-border/80 bg-surface/50 text-muted-foreground">
                      <th className="sticky left-0 z-10 w-16 bg-surface/95 px-2 py-2 text-center font-semibold backdrop-blur print:static print:w-[44px] print:bg-surface print:px-0.5 print:py-1 print:backdrop-blur-none">
                        {tr("ID")}
                      </th>
                      <th className="sticky left-16 z-10 min-w-40 border-r border-border/70 bg-surface/95 px-2.5 py-2 text-left font-semibold backdrop-blur print:static print:w-[116px] print:min-w-0 print:bg-surface print:px-1.5 print:py-1 print:backdrop-blur-none">
                        {tr("Staff member")}
                      </th>
                      {staffReport.days.map((d) => {
                        const isHol =
                          d.isWeeklyHoliday || Boolean(d.holidayTitle);
                        const holidayTip = [
                          d.holidayTitle
                            ? isReportBn && d.holidayTitleBn
                              ? d.holidayTitleBn
                              : d.holidayTitle
                            : null,
                          d.isWeeklyHoliday
                            ? `${tr("Weekly Holiday")} (${weekdayLabel(d.weekday, isReportBn)})`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ");
                        return (
                          <th
                            key={d.day}
                            title={holidayTip || d.iso}
                            className={cn(
                              "min-w-7 px-1 py-1.5 text-center font-semibold tabular-nums print:min-w-0 print:px-0 print:py-1",
                              isHol && "bg-violet-50/90 text-violet-700",
                            )}
                          >
                            <div className="print:text-[8.5px] print:leading-tight">
                              {toLocalizedDigits(d.day, isReportBn)}
                            </div>
                            <div className="text-[9px] font-normal opacity-75 print:text-[7px] print:leading-tight">
                              {shortWeekday(d.weekday, isReportBn)}
                            </div>
                          </th>
                        );
                      })}
                      <th className="border-l border-border/70 px-2 py-2 text-center font-semibold text-emerald-700 print:w-[22px] print:px-0.5 print:py-1">
                        {isReportBn ? "উ" : "P"}
                      </th>
                      <th className="px-2 py-2 text-center font-semibold text-red-700 print:w-[22px] print:px-0.5 print:py-1">
                        {isReportBn ? "অ" : "A"}
                      </th>
                      <th className="px-2 py-2 text-center font-semibold text-amber-700 print:w-[22px] print:px-0.5 print:py-1">
                        {isReportBn ? "দে" : "L"}
                      </th>
                      <th className="px-2 py-2 text-center font-semibold text-sky-700 print:w-[22px] print:px-0.5 print:py-1">
                        {isReportBn ? "ছু" : "Lv"}
                      </th>
                      <th className="px-2.5 py-2 text-center font-semibold text-foreground print:w-[32px] print:px-0.5 print:py-1">
                        %
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {staffReport.staff.map((stf) => {
                      const primary = isReportBn
                        ? stf.nameBn || stf.name
                        : stf.name;
                      const desig = isReportBn
                        ? stf.designationBn || stf.designation
                        : stf.designation || stf.designationBn;
                      return (
                        <tr key={stf.staffId} className="hover:bg-surface/30">
                          <td className="sticky left-0 z-10 bg-white px-2 py-2 text-center font-mono text-[11px] font-semibold text-muted-foreground print:static print:px-0.5 print:py-1 print:text-[8px]">
                            {stf.employeeCode}
                          </td>
                          <td className="sticky left-16 z-10 max-w-44 truncate border-r border-border/70 bg-white px-2.5 py-2 print:static print:max-w-none print:px-1.5 print:py-1">
                            <div className="truncate font-medium text-foreground">
                              {primary}
                            </div>
                            {desig ? (
                              <div className="truncate text-[10px] text-muted-foreground print:text-[7.5px]">
                                {desig}
                              </div>
                            ) : null}
                          </td>
                          {staffReport.days.map((d) => {
                            const entry = stf.byDay[d.day];
                            const isHol =
                              d.isWeeklyHoliday || Boolean(d.holidayTitle);
                            if (entry) {
                              const cellClass =
                                entry.status === "PRESENT"
                                  ? "bg-emerald-50/70 text-emerald-700"
                                  : entry.status === "ABSENT"
                                    ? "bg-red-100/90 text-red-700 font-bold"
                                    : entry.status === "LATE"
                                      ? "bg-amber-100/80 text-amber-800 font-bold"
                                      : "bg-sky-100/80 text-sky-800 font-bold";
                              const timeTip =
                                entry.inTime || entry.outTime
                                  ? `${tr("In")}: ${entry.inTime ? toLocalizedDigits(entry.inTime, isReportBn) : "—"} · ${tr("Out")}: ${entry.outTime ? toLocalizedDigits(entry.outTime, isReportBn) : "—"}`
                                  : undefined;
                              return (
                                <td
                                  key={d.day}
                                  title={timeTip}
                                  className={cn(
                                    "px-1 py-1.5 text-center text-[11px] print:px-0 print:py-1 print:text-[8.5px]",
                                    cellClass,
                                  )}
                                >
                                  {statusCode(entry.status, isReportBn)}
                                </td>
                              );
                            }
                            if (isHol) {
                              const tip =
                                (isReportBn && d.holidayTitleBn) ||
                                d.holidayTitle ||
                                tr("Weekly Holiday");
                              return (
                                <td
                                  key={d.day}
                                  title={tip}
                                  className="bg-violet-50/70 px-1 py-1.5 text-center text-[10px] font-semibold text-violet-600 print:px-0 print:py-1 print:text-[8px]"
                                >
                                  {isReportBn ? "ব" : "H"}
                                </td>
                              );
                            }
                            return (
                              <td
                                key={d.day}
                                className="px-1 py-1.5 text-center text-muted-foreground/35 print:px-0 print:py-1 print:text-[8px]"
                              >
                                ·
                              </td>
                            );
                          })}
                          <td className="border-l border-border/70 px-2 py-2 text-center font-semibold text-emerald-700 tabular-nums print:px-0.5 print:py-1">
                            {toLocalizedDigits(stf.present, isReportBn)}
                          </td>
                          <td className="px-2 py-2 text-center font-semibold text-red-700 tabular-nums print:px-0.5 print:py-1">
                            {toLocalizedDigits(stf.absent, isReportBn)}
                          </td>
                          <td className="px-2 py-2 text-center font-semibold text-amber-700 tabular-nums print:px-0.5 print:py-1">
                            {toLocalizedDigits(stf.late, isReportBn)}
                          </td>
                          <td className="px-2 py-2 text-center font-semibold text-sky-700 tabular-nums print:px-0.5 print:py-1">
                            {toLocalizedDigits(stf.leave, isReportBn)}
                          </td>
                          <td
                            className={cn(
                              "px-2.5 py-2 text-center font-bold tabular-nums print:px-0.5 print:py-1",
                              stf.attendancePct === null
                                ? "text-muted-foreground"
                                : stf.attendancePct >= 75
                                  ? "text-emerald-700"
                                  : stf.attendancePct >= 50
                                    ? "text-amber-700"
                                    : "text-red-700",
                            )}
                          >
                            {stf.attendancePct !== null
                              ? `${toLocalizedDigits(stf.attendancePct, isReportBn)}%`
                              : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )
        ) : !report || report.students.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center text-sm text-muted-foreground">
            <Users className="size-8 opacity-40" />
            <p>{t("No students found in this class and section.")}</p>
          </div>
        ) : (
          <>
            {/* Legend */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-border/70 bg-surface/40 px-4 py-2.5 text-[11px] font-medium text-muted-foreground print:border-0 print:bg-transparent print:px-0 print:py-1 print:text-[9.5px]">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-flex size-5 items-center justify-center rounded bg-emerald-50 font-bold text-emerald-700 print:size-4 print:text-[9px]">
                  {isReportBn ? "উ" : "P"}
                </span>
                {tr("Present")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-flex size-5 items-center justify-center rounded bg-red-100 font-bold text-red-700 print:size-4 print:text-[9px]">
                  {isReportBn ? "অ" : "A"}
                </span>
                {tr("Absent")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-flex size-5 items-center justify-center rounded bg-amber-100 font-bold text-amber-800 print:size-4 print:text-[9px]">
                  {isReportBn ? "দে" : "L"}
                </span>
                {tr("Late")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-flex size-5 items-center justify-center rounded bg-sky-100 font-bold text-sky-800 print:size-4 print:text-[9px]">
                  {isReportBn ? "ছু" : "Lv"}
                </span>
                {tr("Leave")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-flex size-5 items-center justify-center rounded bg-violet-100 font-bold text-violet-700 print:size-4 print:text-[9px]">
                  {isReportBn ? "ব" : "H"}
                </span>
                {tr("Holiday")}
              </span>
            </div>

            <div className="overflow-x-auto print:overflow-visible">
              <table className="attendance-register-table w-full border-collapse text-xs print:text-[9px]">
                <thead>
                  <tr className="border-b border-border/80 bg-surface/50 text-muted-foreground">
                    <th className="sticky left-0 z-10 w-10 bg-surface/95 px-2.5 py-2 text-center font-semibold backdrop-blur print:static print:w-[28px] print:bg-surface print:px-0.5 print:py-1 print:backdrop-blur-none">
                      {tr("Roll")}
                    </th>
                    <th className="sticky left-10 z-10 min-w-36 border-r border-border/70 bg-surface/95 px-2.5 py-2 text-left font-semibold backdrop-blur print:static print:w-[118px] print:min-w-0 print:bg-surface print:px-1.5 print:py-1 print:backdrop-blur-none">
                      {tr("Student Name")}
                    </th>
                    {report.days.map((d) => {
                      const isHol = d.isWeeklyHoliday || Boolean(d.holidayTitle);
                      const holidayTip = [
                        d.holidayTitle
                          ? isReportBn && d.holidayTitleBn
                            ? d.holidayTitleBn
                            : d.holidayTitle
                          : null,
                        d.isWeeklyHoliday
                          ? `${tr("Weekly Holiday")} (${weekdayLabel(d.weekday, isReportBn)})`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      return (
                        <th
                          key={d.day}
                          title={holidayTip || d.iso}
                          className={cn(
                            "min-w-7 px-1 py-1.5 text-center font-semibold tabular-nums print:min-w-0 print:px-0 print:py-1",
                            isHol && "bg-violet-50/90 text-violet-700",
                          )}
                        >
                          <div className="print:text-[8.5px] print:leading-tight">
                            {toLocalizedDigits(d.day, isReportBn)}
                          </div>
                          <div className="text-[9px] font-normal opacity-75 print:text-[7px] print:leading-tight">
                            {shortWeekday(d.weekday, isReportBn)}
                          </div>
                        </th>
                      );
                    })}
                    <th className="border-l border-border/70 px-2 py-2 text-center font-semibold text-emerald-700 print:w-[22px] print:px-0.5 print:py-1">
                      {isReportBn ? "উ" : "P"}
                    </th>
                    <th className="px-2 py-2 text-center font-semibold text-red-700 print:w-[22px] print:px-0.5 print:py-1">
                      {isReportBn ? "অ" : "A"}
                    </th>
                    <th className="px-2 py-2 text-center font-semibold text-amber-700 print:w-[22px] print:px-0.5 print:py-1">
                      {isReportBn ? "দে" : "L"}
                    </th>
                    <th className="px-2 py-2 text-center font-semibold text-sky-700 print:w-[22px] print:px-0.5 print:py-1">
                      {isReportBn ? "ছু" : "Lv"}
                    </th>
                    <th className="px-2.5 py-2 text-center font-semibold text-foreground print:w-[32px] print:px-0.5 print:py-1">
                      %
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {report.students.map((stu) => {
                    const primary = isReportBn
                      ? stu.nameBn || stu.name
                      : stu.name;
                    return (
                      <tr key={stu.enrollmentId} className="hover:bg-surface/30">
                        <td className="sticky left-0 z-10 bg-white px-2.5 py-2 text-center font-bold tabular-nums print:static print:px-0.5 print:py-1">
                          {toLocalizedDigits(stu.rollNumber, isReportBn)}
                        </td>
                        <td className="sticky left-10 z-10 max-w-44 truncate border-r border-border/70 bg-white px-2.5 py-2 font-medium text-foreground print:static print:max-w-none print:px-1.5 print:py-1">
                          {primary}
                        </td>
                        {report.days.map((d) => {
                          const st = stu.byDay[d.day];
                          const isHol =
                            d.isWeeklyHoliday || Boolean(d.holidayTitle);
                          if (st) {
                            const cellClass =
                              st === "PRESENT"
                                ? "bg-emerald-50/70 text-emerald-700"
                                : st === "ABSENT"
                                  ? "bg-red-100/90 text-red-700 font-bold"
                                  : st === "LATE"
                                    ? "bg-amber-100/80 text-amber-800 font-bold"
                                    : "bg-sky-100/80 text-sky-800 font-bold";
                            return (
                              <td
                                key={d.day}
                                className={cn(
                                  "px-1 py-1.5 text-center text-[11px] print:px-0 print:py-1 print:text-[8.5px]",
                                  cellClass,
                                )}
                              >
                                {statusCode(st, isReportBn)}
                              </td>
                            );
                          }
                          if (isHol) {
                            const tip =
                              (isReportBn && d.holidayTitleBn) ||
                              d.holidayTitle ||
                              tr("Weekly Holiday");
                            return (
                              <td
                                key={d.day}
                                title={tip}
                                className="bg-violet-50/70 px-1 py-1.5 text-center text-[10px] font-semibold text-violet-600 print:px-0 print:py-1 print:text-[8px]"
                              >
                                {isReportBn ? "ব" : "H"}
                              </td>
                            );
                          }
                          return (
                            <td
                              key={d.day}
                              className="px-1 py-1.5 text-center text-muted-foreground/35 print:px-0 print:py-1 print:text-[8px]"
                            >
                              ·
                            </td>
                          );
                        })}
                        <td className="border-l border-border/70 px-2 py-2 text-center font-semibold text-emerald-700 tabular-nums print:px-0.5 print:py-1">
                          {toLocalizedDigits(stu.present, isReportBn)}
                        </td>
                        <td className="px-2 py-2 text-center font-semibold text-red-700 tabular-nums print:px-0.5 print:py-1">
                          {toLocalizedDigits(stu.absent, isReportBn)}
                        </td>
                        <td className="px-2 py-2 text-center font-semibold text-amber-700 tabular-nums print:px-0.5 print:py-1">
                          {toLocalizedDigits(stu.late, isReportBn)}
                        </td>
                        <td className="px-2 py-2 text-center font-semibold text-sky-700 tabular-nums print:px-0.5 print:py-1">
                          {toLocalizedDigits(stu.leave, isReportBn)}
                        </td>
                        <td
                          className={cn(
                            "px-2.5 py-2 text-center font-bold tabular-nums print:px-0.5 print:py-1",
                            stu.attendancePct === null
                              ? "text-muted-foreground"
                              : stu.attendancePct >= 75
                                ? "text-emerald-700"
                                : stu.attendancePct >= 50
                                  ? "text-amber-700"
                                  : "text-red-700",
                          )}
                        >
                          {stu.attendancePct !== null
                            ? `${toLocalizedDigits(stu.attendancePct, isReportBn)}%`
                            : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
