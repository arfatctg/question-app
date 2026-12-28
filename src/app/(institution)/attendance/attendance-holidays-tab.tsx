"use client";

import * as React from "react";
import {
  CalendarDays,
  CalendarOff,
  Check,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLocale, useT } from "@/i18n/client";
import {
  createInstitutionHoliday,
  deleteInstitutionHoliday,
  updateWeeklyHolidays,
} from "@/lib/attendance-actions";
import {
  WEEKDAYS,
  type InstitutionHolidayItem,
} from "@/lib/attendance-holidays";
import { cn } from "@/lib/utils";

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

function toLocalizedDigits(value: number | string, isBn: boolean): string {
  const s = String(value);
  if (!isBn) return s;
  return s.replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function formatShortDate(iso: string, locale: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  try {
    return new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(dt);
  } catch {
    return iso;
  }
}

function countRangeDays(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split("-").map(Number);
  const [ey, em, ed] = endIso.split("-").map(Number);
  const startMs = Date.UTC(sy, sm - 1, sd);
  const endMs = Date.UTC(ey, em - 1, ed);
  return Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1);
}

export function AttendanceHolidaysTab({
  todayIso,
  canManageHolidays,
  weeklyHolidays,
  holidays,
  onWeeklyHolidaysUpdated,
  onHolidayCreated,
  onHolidayDeleted,
}: {
  todayIso: string;
  canManageHolidays: boolean;
  weeklyHolidays: number[];
  holidays: InstitutionHolidayItem[];
  onWeeklyHolidaysUpdated: (days: number[]) => void;
  onHolidayCreated: (holiday: InstitutionHolidayItem) => void;
  onHolidayDeleted: (id: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const isBn = locale === "bn";

  const [selectedDays, setSelectedDays] =
    React.useState<number[]>(weeklyHolidays);
  const [savingWeekly, setSavingWeekly] = React.useState(false);

  const [title, setTitle] = React.useState("");
  const [titleBn, setTitleBn] = React.useState("");
  const [startDate, setStartDate] = React.useState(todayIso);
  const [endDate, setEndDate] = React.useState(todayIso);
  const [note, setNote] = React.useState("");
  const [creating, setCreating] = React.useState(false);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);

  React.useEffect(() => {
    setSelectedDays(weeklyHolidays);
  }, [weeklyHolidays]);

  const weeklyChanged = React.useMemo(() => {
    const a = [...selectedDays].sort((x, y) => x - y).join(",");
    const b = [...weeklyHolidays].sort((x, y) => x - y).join(",");
    return a !== b;
  }, [selectedDays, weeklyHolidays]);

  function toggleWeekday(day: number) {
    if (!canManageHolidays) return;
    setSelectedDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day],
    );
  }

  async function handleSaveWeekly() {
    if (!canManageHolidays || savingWeekly) return;
    setSavingWeekly(true);
    try {
      const res = await updateWeeklyHolidays({ days: selectedDays });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      onWeeklyHolidaysUpdated(res.days);
      toast.success(t("Weekly holidays saved."));
    } catch {
      toast.error(t("Could not save weekly holidays."));
    } finally {
      setSavingWeekly(false);
    }
  }

  async function handleCreateHoliday(event: React.FormEvent) {
    event.preventDefault();
    if (!canManageHolidays || creating) return;
    setCreating(true);
    try {
      const res = await createInstitutionHoliday({
        startDate,
        endDate: endDate || startDate,
        title,
        titleBn,
        note,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      onHolidayCreated(res.holiday);
      setTitle("");
      setTitleBn("");
      setNote("");
      toast.success(t("Holiday added."));
    } catch {
      toast.error(t("Could not add holiday."));
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteHoliday(id: string) {
    if (!canManageHolidays || deletingId) return;
    setDeletingId(id);
    try {
      const res = await deleteInstitutionHoliday({ id });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      onHolidayDeleted(id);
      toast.success(t("Holiday removed."));
    } catch {
      toast.error(t("Could not remove holiday."));
    } finally {
      setDeletingId(null);
    }
  }

  const sortedHolidays = React.useMemo(
    () =>
      [...holidays].sort((a, b) => b.startDate.localeCompare(a.startDate)),
    [holidays],
  );

  return (
    <div className="flex flex-col gap-5">
      {/* 1. Weekly Holidays Card */}
      <div className="flex flex-col gap-4 rounded-2xl border border-border/80 bg-white p-5 shadow-2xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-700">
              <CalendarOff className="size-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">
                {t("Weekly Holidays")}
              </h2>
              <p className="text-xs text-muted-foreground">
                {t(
                  "Select your institution's weekly off-days. Attendance on these days is automatically marked as Holiday.",
                )}
              </p>
            </div>
          </div>

          {canManageHolidays ? (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setSelectedDays([5])}
                className="rounded-lg border border-border/80 bg-surface/60 px-2.5 py-1 font-medium text-foreground transition hover:bg-surface"
              >
                {t("Friday only")}
              </button>
              <button
                type="button"
                onClick={() => setSelectedDays([5, 6])}
                className="rounded-lg border border-border/80 bg-surface/60 px-2.5 py-1 font-medium text-foreground transition hover:bg-surface"
              >
                {t("Fri & Sat")}
              </button>
              <button
                type="button"
                onClick={() => setSelectedDays([])}
                className="rounded-lg border border-border/80 bg-surface/60 px-2.5 py-1 font-medium text-muted-foreground transition hover:bg-surface hover:text-foreground"
              >
                {t("None")}
              </button>
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-7">
          {WEEKDAYS.map((w) => {
            const active = selectedDays.includes(w.day);
            return (
              <button
                key={w.day}
                type="button"
                disabled={!canManageHolidays}
                aria-pressed={active}
                onClick={() => toggleWeekday(w.day)}
                className={cn(
                  "flex flex-col items-center justify-center gap-0.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition",
                  active
                    ? "border-violet-400 bg-violet-50 text-violet-800 shadow-2xs"
                    : "border-border/80 bg-white text-muted-foreground hover:bg-surface/60 hover:text-foreground",
                  !canManageHolidays && "cursor-default opacity-80",
                )}
              >
                <span>{isBn ? w.shortBn : w.shortEn}</span>
                <span className="text-[10px] font-normal opacity-80">
                  {active ? t("Holiday") : t("Working")}
                </span>
              </button>
            );
          })}
        </div>

        {canManageHolidays ? (
          <div className="flex justify-end">
            <Button
              type="button"
              variant="brand"
              size="sm"
              disabled={!weeklyChanged || savingWeekly}
              onClick={handleSaveWeekly}
              className="rounded-xl"
            >
              {savingWeekly ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Check className="size-4" />
              )}
              {savingWeekly ? t("Saving…") : t("Save weekly holidays")}
            </Button>
          </div>
        ) : null}
      </div>

      {/* 2. Other / Special Holidays Card */}
      <div className="flex flex-col gap-4 rounded-2xl border border-border/80 bg-white p-5 shadow-2xs">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand">
            <CalendarDays className="size-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-foreground">
              {t("Other & Special Holidays")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {t(
                "Add national holidays, Eid/Puja vacations, winter breaks, or sudden off-days. Dates in these ranges are marked as Holiday.",
              )}
            </p>
          </div>
        </div>

        {canManageHolidays ? (
          <form
            onSubmit={handleCreateHoliday}
            className="grid gap-3 rounded-xl border border-border/70 bg-surface/40 p-4 sm:grid-cols-2"
          >
            <div className="space-y-1.5">
              <Label htmlFor="holiday-title" className="text-xs font-semibold">
                {t("Holiday name")}
              </Label>
              <Input
                id="holiday-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("e.g. Victory Day / Eid Vacation")}
                required
                maxLength={120}
                className="h-9 rounded-xl bg-white text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="holiday-title-bn"
                className="text-xs font-semibold"
              >
                {t("Holiday name in Bangla (optional)")}
              </Label>
              <Input
                id="holiday-title-bn"
                value={titleBn}
                onChange={(e) => setTitleBn(e.target.value)}
                placeholder={t("e.g. বিজয় দিবস / ঈদের ছুটি")}
                maxLength={120}
                className="h-9 rounded-xl bg-white text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="holiday-start" className="text-xs font-semibold">
                {t("Start date")}
              </Label>
              <Input
                id="holiday-start"
                type="date"
                value={startDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setStartDate(val);
                  if (!endDate || endDate < val) setEndDate(val);
                }}
                required
                className="h-9 rounded-xl bg-white text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="holiday-end" className="text-xs font-semibold">
                {t("End date")}
              </Label>
              <Input
                id="holiday-end"
                type="date"
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
                required
                className="h-9 rounded-xl bg-white text-sm"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="holiday-note" className="text-xs font-semibold">
                {t("Note (optional)")}
              </Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="holiday-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={t("Optional notice or reason")}
                  maxLength={300}
                  className="h-9 flex-1 rounded-xl bg-white text-sm"
                />
                <Button
                  type="submit"
                  variant="brand"
                  size="sm"
                  disabled={creating || !title.trim() || !startDate}
                  className="h-9 shrink-0 rounded-xl px-4"
                >
                  {creating ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Plus className="size-4" />
                  )}
                  {t("Add holiday")}
                </Button>
              </div>
            </div>
          </form>
        ) : null}

        {sortedHolidays.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border py-8 text-center text-sm text-muted-foreground">
            {t("No special holidays added yet.")}
          </p>
        ) : (
          <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/70">
            {sortedHolidays.map((h) => {
              const daysCount = countRangeDays(h.startDate, h.endDate);
              const primaryTitle = isBn ? h.titleBn || h.title : h.title;
              const secondaryTitle = isBn
                ? h.titleBn
                  ? h.title
                  : null
                : h.titleBn || null;
              const dateText =
                h.startDate === h.endDate
                  ? formatShortDate(h.startDate, locale)
                  : `${formatShortDate(h.startDate, locale)} – ${formatShortDate(h.endDate, locale)}`;

              return (
                <li
                  key={h.id}
                  className="flex items-center justify-between gap-3 bg-white px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">
                        {primaryTitle}
                      </span>
                      {secondaryTitle ? (
                        <span className="text-xs text-muted-foreground">
                          ({secondaryTitle})
                        </span>
                      ) : null}
                      <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700 tabular-nums">
                        {toLocalizedDigits(daysCount, isBn)}{" "}
                        {daysCount === 1 ? t("day") : t("days")}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {dateText}
                      {h.note ? ` · ${h.note}` : ""}
                    </p>
                  </div>

                  {canManageHolidays ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={deletingId === h.id}
                      onClick={() => handleDeleteHoliday(h.id)}
                      aria-label={`${t("Delete")}: ${primaryTitle}`}
                      title={t("Delete")}
                    >
                      {deletingId === h.id ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Trash2 className="size-4 text-destructive" />
                      )}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
