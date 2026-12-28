"use client";

import * as React from "react";
import Link from "next/link";
import {
  Briefcase,
  Calendar,
  CalendarOff,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  RotateCcw,
  Search,
  UserPlus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  getStaffAttendanceSheet,
  saveStaffAttendanceSheet,
} from "@/lib/attendance-actions";
import {
  isDateHoliday,
  resolveDateHoliday,
  weekdayLabel,
  type InstitutionHolidayItem,
} from "@/lib/attendance-holidays";
import type {
  AttendanceStatusValue,
  StaffAttendanceRow,
  StaffAttendanceSheetData,
} from "@/lib/attendance-queries";
import {
  STAFF_CATEGORIES,
  STAFF_CATEGORY_META,
  type StaffCategoryValue,
} from "@/lib/staff-types";
import { cn } from "@/lib/utils";

type FilterKey = "ALL" | AttendanceStatusValue;

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

function toLocalizedDigits(value: number | string, isBn: boolean): string {
  const s = String(value);
  if (!isBn) return s;
  return s.replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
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

function currentLocalTimeHHMM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

const AVATAR_TONES = [
  "bg-emerald-100/90 text-emerald-800",
  "bg-indigo-100/90 text-indigo-800",
  "bg-amber-100/90 text-amber-800",
  "bg-sky-100/90 text-sky-800",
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

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}

export function StaffAttendanceTab({
  todayIso,
  date,
  onDateChange,
  weeklyHolidays,
  holidays,
  canManageHolidays,
  onHolidayCreated,
  onOpenHolidaysTab,
  onSaved,
  initialSheet,
}: {
  todayIso: string;
  date: string;
  onDateChange: (nextDate: string) => void;
  weeklyHolidays: number[];
  holidays: InstitutionHolidayItem[];
  canManageHolidays: boolean;
  onHolidayCreated: (holiday: InstitutionHolidayItem) => void;
  onOpenHolidaysTab: () => void;
  onSaved: () => void;
  initialSheet: StaffAttendanceSheetData | null;
}) {
  const t = useT();
  const locale = useLocale();
  const isBn = locale === "bn";

  const [taken, setTaken] = React.useState(initialSheet?.taken ?? false);
  const [savedAt, setSavedAt] = React.useState<string | null>(
    initialSheet?.savedAt ?? null,
  );
  const [savedBy, setSavedBy] = React.useState<string | null>(
    initialSheet?.savedBy ?? null,
  );
  const [staff, setStaff] = React.useState<StaffAttendanceRow[]>(
    initialSheet?.staff ?? [],
  );
  const [loadedDate, setLoadedDate] = React.useState<string | null>(
    initialSheet?.date ?? null,
  );
  const [dirty, setDirty] = React.useState(false);

  const [filter, setFilter] = React.useState<FilterKey>("ALL");
  const [categoryFilter, setCategoryFilter] = React.useState<string>("ALL");
  const [searchQuery, setSearchQuery] = React.useState("");

  const [bulkInTime, setBulkInTime] = React.useState("08:30");
  const [bulkOutTime, setBulkOutTime] = React.useState("14:00");

  const [overrideHoliday, setOverrideHoliday] = React.useState(false);
  const [quickHolidayOpen, setQuickHolidayOpen] = React.useState(false);
  const [quickHolidayTitle, setQuickHolidayTitle] = React.useState("");
  const [quickHolidaySaving, setQuickHolidaySaving] = React.useState(false);

  const [loading, setLoading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const requestSeqRef = React.useRef(0);
  const dateInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (loadedDate === date) return;
    let cancelled = false;
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setOverrideHoliday(false);
    setQuickHolidayOpen(false);
    getStaffAttendanceSheet({ date })
      .then((res) => {
        if (cancelled || seq !== requestSeqRef.current) return;
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        setStaff(res.data.staff);
        setTaken(res.data.taken);
        setSavedAt(res.data.savedAt);
        setSavedBy(res.data.savedBy);
        setLoadedDate(res.data.date);
        setDirty(false);
        setFilter("ALL");
      })
      .catch(() => {
        if (!cancelled && seq === requestSeqRef.current) {
          toast.error(t("Could not load attendance sheet."));
        }
      })
      .finally(() => {
        if (!cancelled && seq === requestSeqRef.current) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [date, loadedDate, t]);

  const dateHolidayInfo = React.useMemo(
    () => resolveDateHoliday(date, weeklyHolidays, holidays),
    [date, weeklyHolidays, holidays],
  );
  const dateIsHoliday = isDateHoliday(dateHolidayInfo);
  const holidayTitleList = dateHolidayInfo.specialHolidays.map((h) =>
    isBn && h.titleBn ? h.titleBn : h.title,
  );
  const showHolidayLock = dateIsHoliday && !taken && !overrideHoliday;

  function setRowStatus(staffId: string, status: AttendanceStatusValue) {
    setStaff((prev) =>
      prev.map((row) => {
        if (row.staffId !== staffId) return row;
        const isOff = status === "ABSENT" || status === "LEAVE";
        return {
          ...row,
          status,
          inTime: isOff ? null : row.inTime,
          outTime: isOff ? null : row.outTime,
        };
      }),
    );
    setDirty(true);
  }

  function setRowTime(
    staffId: string,
    field: "inTime" | "outTime",
    value: string,
  ) {
    setStaff((prev) =>
      prev.map((row) =>
        row.staffId === staffId ? { ...row, [field]: value || null } : row,
      ),
    );
    setDirty(true);
  }

  function stampCurrentTime(staffId: string, field: "inTime" | "outTime") {
    setRowTime(staffId, field, currentLocalTimeHHMM());
  }

  function applyBulkTimes() {
    if (!bulkInTime && !bulkOutTime) {
      toast.error(t("Enter an In or Out time first."));
      return;
    }
    let updated = 0;
    setStaff((prev) =>
      prev.map((row) => {
        if (row.status !== "PRESENT" && row.status !== "LATE") return row;
        updated += 1;
        return {
          ...row,
          inTime: bulkInTime || row.inTime,
          outTime: bulkOutTime || row.outTime,
        };
      }),
    );
    const presentOrLate = staff.filter(
      (r) => r.status === "PRESENT" || r.status === "LATE",
    ).length;
    if (presentOrLate > 0) {
      setDirty(true);
      toast.success(
        t("Applied In/Out time to {count} present staff.", {
          count: presentOrLate || updated,
        }),
      );
    } else {
      toast.info(t("No present staff to update."));
    }
  }

  function markAllPresent() {
    setStaff((prev) =>
      prev.map((row) =>
        row.status === "PRESENT" ? row : { ...row, status: "PRESENT" },
      ),
    );
    setDirty(true);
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
      onHolidayCreated(res.holiday);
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
    if (staff.length === 0 || saving) return;
    setSaving(true);
    try {
      const res = await saveStaffAttendanceSheet({
        date,
        entries: staff.map((s) => ({
          staffId: s.staffId,
          status: s.status,
          inTime: s.inTime,
          outTime: s.outTime,
          note: s.note,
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
      onSaved();
      toast.success(t("Staff attendance saved."));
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
    for (const s of staff) {
      if (s.status === "PRESENT") present += 1;
      else if (s.status === "ABSENT") absent += 1;
      else if (s.status === "LATE") late += 1;
      else if (s.status === "LEAVE") leave += 1;
    }
    return { total: staff.length, present, absent, late, leave };
  }, [staff]);

  const countsByCategory = React.useMemo(() => {
    const map = new Map<StaffCategoryValue, number>();
    for (const s of staff) {
      map.set(s.category, (map.get(s.category) ?? 0) + 1);
    }
    return map;
  }, [staff]);

  const visibleStaff = React.useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return staff.filter((row) => {
      if (filter !== "ALL" && row.status !== filter) return false;
      if (categoryFilter !== "ALL" && row.category !== categoryFilter) {
        return false;
      }
      if (!needle) return true;
      return [
        row.employeeCode,
        row.name,
        row.nameBn ?? "",
        row.designation ?? "",
        row.designationBn ?? "",
      ].some((v) => v.toLowerCase().includes(needle));
    });
  }, [staff, filter, categoryFilter, searchQuery]);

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

  const hasNonPresent =
    counts.absent > 0 || counts.late > 0 || counts.leave > 0;

  return (
    <div className="flex flex-col gap-4">
      {/* Top Date & Category Selector Card */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-white p-3.5 shadow-2xs sm:p-4">
        <div className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-surface/40 px-1.5 py-1">
          <button
            type="button"
            onClick={() => onDateChange(shiftIsoDate(date, -1))}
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
              onChange={(e) => {
                if (e.target.value) onDateChange(e.target.value);
              }}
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
                onClick={() => onDateChange(todayIso)}
                className="shrink-0 rounded-full bg-brand/10 px-2.5 py-0.5 text-[11px] font-semibold text-brand transition hover:bg-brand/15"
              >
                {t("Today")}
              </button>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => onDateChange(shiftIsoDate(date, 1))}
            aria-label={t("Next day")}
            className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-white hover:text-foreground hover:shadow-2xs"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>

        {/* Category Filter + Quick Default In/Out Time Bar */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="h-9 rounded-xl bg-white text-xs font-medium sm:w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">
                {t("All categories")} ({toLocalizedDigits(staff.length, isBn)})
              </SelectItem>
              {STAFF_CATEGORIES.map((cat) => {
                const cnt = countsByCategory.get(cat) ?? 0;
                if (cnt === 0) return null;
                const m = STAFF_CATEGORY_META[cat];
                return (
                  <SelectItem key={cat} value={cat}>
                    {isBn ? m.labelBn : m.labelEn} ({toLocalizedDigits(cnt, isBn)})
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>

          {staff.length > 0 && !showHolidayLock ? (
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border/70 bg-surface/40 px-2.5 py-1.5 text-xs">
              <span className="font-semibold text-muted-foreground">
                {t("In")}:
              </span>
              <input
                type="time"
                value={bulkInTime}
                onChange={(e) => setBulkInTime(e.target.value)}
                aria-label={t("Default In time")}
                className="h-7 rounded-lg border border-border bg-white px-2 text-xs font-medium text-foreground"
              />
              <span className="ml-1 font-semibold text-muted-foreground">
                {t("Out")}:
              </span>
              <input
                type="time"
                value={bulkOutTime}
                onChange={(e) => setBulkOutTime(e.target.value)}
                aria-label={t("Default Out time")}
                className="h-7 rounded-lg border border-border bg-white px-2 text-xs font-medium text-foreground"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={applyBulkTimes}
                className="ml-1 h-7 rounded-lg bg-white px-2.5 text-[11px] font-semibold"
              >
                {t("Apply to present")}
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      {/* Holiday Screen */}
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
            {holidayTitleList.length > 0 && dateHolidayInfo.isWeeklyHoliday ? (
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
            {staff.length > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setOverrideHoliday(true)}
                className="rounded-xl"
              >
                {t("Take attendance anyway (Special duty)")}
              </Button>
            ) : null}
            {canManageHolidays ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onOpenHolidaysTab}
                className="rounded-xl text-violet-700 hover:bg-violet-50 hover:text-violet-900"
              >
                {t("Manage holidays")}
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="flex flex-col overflow-hidden rounded-2xl border border-border/80 bg-white shadow-2xs">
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

          {/* Controls Header */}
          <div className="flex flex-col gap-3 border-b border-border/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                {taken ? (
                  <span className="inline-flex items-center gap-1.5 text-emerald-700">
                    <CheckCircle2 className="size-4 shrink-0" />
                    <span>{t("Staff attendance taken")}</span>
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
                {hasNonPresent ? (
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

            {/* Filter Pills */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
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
                  setFilter((cur) => (cur === "PRESENT" ? "ALL" : "PRESENT"))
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
                placeholder={t("Search staff by name, ID, or designation…")}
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

          {/* Staff List */}
          <div className="relative min-h-[220px]">
            {loading ? (
              <div className="flex flex-col items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
                <Loader2 className="size-5 animate-spin text-brand" />
                <span>{t("Loading staff…")}</span>
              </div>
            ) : staff.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
                <div className="flex size-12 items-center justify-center rounded-full bg-surface text-muted-foreground">
                  <Briefcase className="size-6" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">
                    {t("No active staff members found.")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t(
                      "Add teachers, office staff, peons, and security guards under Team & Staff first.",
                    )}
                  </p>
                </div>
                <Button asChild variant="outline" size="sm">
                  <Link href="/settings/team">
                    <UserPlus className="size-4" />
                    {t("Manage staff")}
                  </Link>
                </Button>
              </div>
            ) : visibleStaff.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center text-sm text-muted-foreground">
                <p>{t("No staff match your search or filters.")}</p>
                <button
                  type="button"
                  onClick={() => {
                    setFilter("ALL");
                    setCategoryFilter("ALL");
                    setSearchQuery("");
                  }}
                  className="text-xs font-semibold text-brand hover:underline"
                >
                  {t("Clear filters")}
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {visibleStaff.map((row) => {
                  const primaryName = isBn ? row.nameBn || row.name : row.name;
                  const designation = isBn
                    ? row.designationBn || row.designation
                    : row.designation || row.designationBn;
                  const catMeta = STAFF_CATEGORY_META[row.category];
                  const isOff =
                    row.status === "ABSENT" || row.status === "LEAVE";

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
                      key={row.staffId}
                      className={cn(
                        "flex flex-col gap-2.5 px-3.5 py-3 transition-colors sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-4",
                        rowTint,
                      )}
                    >
                      {/* Staff Identity */}
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <div
                          className={cn(
                            "flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-bold select-none",
                            avatarTone(row.staffId),
                          )}
                          aria-hidden="true"
                        >
                          {initialsOf(row.name)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-semibold text-foreground">
                              {primaryName}
                            </span>
                            <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                              {row.employeeCode}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <span
                              className={cn(
                                "inline-flex items-center rounded-full border px-2 py-0 text-[10px] font-semibold",
                                catMeta.badgeClass,
                              )}
                            >
                              {isBn ? catMeta.labelBn : catMeta.labelEn}
                            </span>
                            {designation ? (
                              <span className="truncate">{designation}</span>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      {/* In / Out Time + Status Toggle */}
                      <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                        <div
                          className={cn(
                            "flex items-center gap-1.5 text-xs",
                            isOff && "pointer-events-none opacity-40",
                          )}
                        >
                          <div className="flex items-center gap-1 rounded-lg border border-border/80 bg-white px-1.5 py-0.5">
                            <button
                              type="button"
                              disabled={isOff}
                              onClick={() =>
                                stampCurrentTime(row.staffId, "inTime")
                              }
                              title={t("Set current time as In time")}
                              className="text-[10px] font-semibold text-muted-foreground hover:text-brand"
                            >
                              {t("In")}
                            </button>
                            <input
                              type="time"
                              disabled={isOff}
                              value={row.inTime ?? ""}
                              onChange={(e) =>
                                setRowTime(
                                  row.staffId,
                                  "inTime",
                                  e.target.value,
                                )
                              }
                              aria-label={`${primaryName} ${t("In")}`}
                              className="h-6 w-[82px] bg-transparent text-[11px] font-medium text-foreground outline-none"
                            />
                          </div>

                          <div className="flex items-center gap-1 rounded-lg border border-border/80 bg-white px-1.5 py-0.5">
                            <button
                              type="button"
                              disabled={isOff}
                              onClick={() =>
                                stampCurrentTime(row.staffId, "outTime")
                              }
                              title={t("Set current time as Out time")}
                              className="text-[10px] font-semibold text-muted-foreground hover:text-brand"
                            >
                              {t("Out")}
                            </button>
                            <input
                              type="time"
                              disabled={isOff}
                              value={row.outTime ?? ""}
                              onChange={(e) =>
                                setRowTime(
                                  row.staffId,
                                  "outTime",
                                  e.target.value,
                                )
                              }
                              aria-label={`${primaryName} ${t("Out")}`}
                              className="h-6 w-[82px] bg-transparent text-[11px] font-medium text-foreground outline-none"
                            />
                          </div>
                        </div>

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
                                aria-pressed={active}
                                title={btn.label}
                                onClick={() =>
                                  setRowStatus(row.staffId, btn.value)
                                }
                                className={cn(
                                  "flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-xs font-medium transition select-none",
                                  active
                                    ? btn.activeClass
                                    : "text-muted-foreground hover:bg-surface hover:text-foreground",
                                )}
                              >
                                {btn.short}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Sticky Bottom Save Bar */}
          {staff.length > 0 ? (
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
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
