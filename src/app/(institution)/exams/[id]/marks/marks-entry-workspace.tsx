"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ClipboardPaste,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Settings,
  Trash2,
  Unlock,
} from "lucide-react";
import { toast } from "sonner";
import { BackLink } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/client";
import {
  saveExamMarks,
  toggleExamResultsLock,
  updateExamGpaScale,
} from "@/lib/result-actions";
import {
  evaluateSubjectMark,
  GPA_SCALE,
  type GpaScaleBand,
} from "@/lib/results";

type StudentMarkRow = {
  enrollmentId: string;
  section: string;
  rollNumber: number;
  studentCode: string;
  name: string;
  nameBn: string | null;
  cqMarks: number | null;
  mcqMarks: number | null;
  practicalMarks: number | null;
  cqFullMarks: number | null;
  mcqFullMarks: number | null;
  obtainedMarks: number;
  fullMarks: number;
  isOptional: boolean;
  isAbsent: boolean;
  remarks: string;
};

const SELECT_CLASS =
  "h-10 w-full min-w-0 max-w-full rounded-lg border border-border/70 bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/25 sm:w-auto";

function parseNum(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const num = Number.parseFloat(trimmed);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

export function MarksEntryWorkspace({
  exam,
  classes,
  subjects,
  selectedClassId,
  selectedSubjectId,
  selectedSlotId,
  defaultFullMarks,
  canManage,
  students,
}: {
  exam: {
    id: string;
    name: string;
    academicYear: string;
    countsForResult: boolean;
    separatePass: boolean;
    passMarkPercent: number;
    gpaScale: GpaScaleBand[];
    resultsLocked: boolean;
  };
  classes: { id: string; name: string; nameBn: string }[];
  subjects: { id: string; name: string; nameBn: string; fullMarks: number }[];
  selectedClassId: string;
  selectedSubjectId: string;
  selectedSlotId: string | null;
  defaultFullMarks: number;
  canManage: boolean;
  students: StudentMarkRow[];
}) {
  const t = useT();
  const router = useRouter();
  const [gpaOpen, setGpaOpen] = React.useState(false);
  const [gpaDraft, setGpaDraft] = React.useState<GpaScaleBand[]>(exam.gpaScale);
  const [passMarkDraft, setPassMarkDraft] = React.useState(exam.passMarkPercent);
  const [savingGpa, setSavingGpa] = React.useState(false);

  async function handleSaveGpaScale() {
    setSavingGpa(true);
    const res = await updateExamGpaScale({
      examId: exam.id,
      gpaScale: gpaDraft,
      passMarkPercent: passMarkDraft,
    });
    setSavingGpa(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setGpaDraft(res.gpaScale);
    setGpaOpen(false);
    toast.success(t("GPA scale updated."));
    router.refresh();
  }
  const [sectionFilter, setSectionFilter] = React.useState("");
  const [cqFullMarks, setCqFullMarks] = React.useState(() => {
    const first = students[0];
    if (first?.cqFullMarks != null) return String(first.cqFullMarks);
    return String(first?.fullMarks ?? defaultFullMarks);
  });
  const [mcqFullMarks, setMcqFullMarks] = React.useState(() => {
    const first = students[0];
    return String(first?.mcqFullMarks ?? 0);
  });
  const [separatePass, setSeparatePass] = React.useState(exam.separatePass);
  const [rows, setRows] = React.useState<StudentMarkRow[]>(students);
  const [saving, setSaving] = React.useState(false);
  const [pasteOpen, setPasteOpen] = React.useState(false);
  const [pasteText, setPasteText] = React.useState("");

  React.useEffect(() => {
    setRows(students);
    const first = students[0];
    setCqFullMarks(
      first?.cqFullMarks != null
        ? String(first.cqFullMarks)
        : String(first?.fullMarks ?? defaultFullMarks),
    );
    setMcqFullMarks(String(first?.mcqFullMarks ?? 0));
  }, [students, defaultFullMarks]);

  React.useEffect(() => {
    setSeparatePass(exam.separatePass);
  }, [exam.separatePass]);

  const sections = React.useMemo(
    () => Array.from(new Set(rows.map((r) => r.section).filter(Boolean))).sort(),
    [rows],
  );

  const visibleRows = React.useMemo(
    () =>
      sectionFilter ? rows.filter((r) => r.section === sectionFilter) : rows,
    [rows, sectionFilter],
  );

  const allOptionalSelected =
    visibleRows.length > 0 && visibleRows.every((r) => r.isOptional);

  function toggleAllOptional(checked: boolean) {
    const visibleIds = new Set(visibleRows.map((r) => r.enrollmentId));
    setRows((prev) =>
      prev.map((r) =>
        visibleIds.has(r.enrollmentId) ? { ...r, isOptional: checked } : r,
      ),
    );
  }

  const parsedCqFullMarks = Math.max(0, Number.parseFloat(cqFullMarks) || 0);
  const parsedMcqFullMarks = Math.max(0, Number.parseFloat(mcqFullMarks) || 0);
  const parsedFullMarks = Math.max(1, parsedCqFullMarks + parsedMcqFullMarks);

  function updateRow(enrollmentId: string, patch: Partial<StudentMarkRow>) {
    setRows((prev) =>
      prev.map((r) => (r.enrollmentId === enrollmentId ? { ...r, ...patch } : r)),
    );
  }

  async function handleSave() {
    if (!selectedSubjectId || rows.length === 0) return;
    setSaving(true);
    try {
      const res = await saveExamMarks({
        examId: exam.id,
        slotId: selectedSlotId,
        subjectId: selectedSubjectId,
        separatePass,
        rows: rows.map((r) => ({
          enrollmentId: r.enrollmentId,
          cqMarks: r.cqMarks,
          mcqMarks: r.mcqMarks,
          practicalMarks: r.practicalMarks,
          cqFullMarks: parsedCqFullMarks,
          mcqFullMarks: parsedMcqFullMarks,
          obtainedMarks: r.obtainedMarks,
          fullMarks: parsedFullMarks,
          isOptional: r.isOptional,
          isAbsent: r.isAbsent,
          remarks: r.remarks,
        })),
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(t("Marks saved."));
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  function applyPastedMarks() {
    const lines = pasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const byRoll = new Map<
      number,
      { cq: number | null; mcq: number | null; practical: number | null; total: number }
    >();

    for (const line of lines) {
      const parts = line.includes("\t")
        ? line.split("\t")
        : line.split(",").map((p) => p.trim());
      const roll = Number.parseInt(parts[0] ?? "", 10);
      if (!Number.isFinite(roll) || roll < 1) continue;
      if (parts.length === 2) {
        const total = parseNum(parts[1] ?? "") ?? 0;
        byRoll.set(roll, { cq: null, mcq: null, practical: null, total });
      } else {
        const cq = parseNum(parts[1] ?? "");
        const mcq = parseNum(parts[2] ?? "");
        const practical = parseNum(parts[3] ?? "");
        const total = (cq ?? 0) + (mcq ?? 0) + (practical ?? 0);
        byRoll.set(roll, { cq, mcq, practical, total });
      }
    }

    setRows((prev) =>
      prev.map((r) => {
        const match = byRoll.get(r.rollNumber);
        if (!match) return r;
        return {
          ...r,
          cqMarks: match.cq,
          mcqMarks: match.mcq,
          practicalMarks: match.practical,
          obtainedMarks: match.total,
          isAbsent: false,
        };
      }),
    );
    setPasteOpen(false);
    setPasteText("");
  }

  async function toggleLock() {
    const res = await toggleExamResultsLock({
      examId: exam.id,
      locked: !exam.resultsLocked,
    });
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(
      exam.resultsLocked ? t("Results unlocked.") : t("Results locked."),
    );
    router.refresh();
  }

  const disabled = !canManage || exam.resultsLocked;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <BackLink href={`/exams/${exam.id}`}>{exam.name}</BackLink>

      <PageHeader
        title={t("Bulk marks entry")}
        description={`${exam.name} · ${exam.academicYear}`}
        actions={
          canManage ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setGpaDraft(exam.gpaScale);
                  setPassMarkDraft(exam.passMarkPercent);
                  setGpaOpen(true);
                }}
              >
                <Settings />
                {t("GPA scale")}
              </Button>
              <Button variant="outline" onClick={toggleLock}>
                {exam.resultsLocked ? <Unlock /> : <Lock />}
                {exam.resultsLocked ? t("Unlock results") : t("Lock results")}
              </Button>
              <Button
                variant="outline"
                disabled={disabled || rows.length === 0}
                onClick={() => setPasteOpen(true)}
              >
                <ClipboardPaste />
                {t("Bulk import")}
              </Button>
              <Button
                variant="brand"
                disabled={disabled || saving || rows.length === 0}
                onClick={handleSave}
              >
                {saving ? <Loader2 className="animate-spin" /> : <Save />}
                {t("Save marks")}
              </Button>
            </div>
          ) : null
        }
      />

      {exam.resultsLocked ? (
        <div className="flex items-center gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <Lock className="size-4" />
          {t("Results are locked")}
        </div>
      ) : null}

      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label={t("Class")}
            value={selectedClassId}
            onChange={(e) =>
              router.push(`/exams/${exam.id}/marks?classId=${e.target.value}`)
            }
            className={SELECT_CLASS}
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nameBn} · {c.name}
              </option>
            ))}
          </select>

          <select
            aria-label={t("Subject")}
            value={selectedSubjectId}
            onChange={(e) =>
              router.push(
                `/exams/${exam.id}/marks?classId=${selectedClassId}&subjectId=${e.target.value}`,
              )
            }
            className={SELECT_CLASS}
          >
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nameBn} · {s.name}
              </option>
            ))}
          </select>

          {sections.length > 0 ? (
            <select
              aria-label={t("Section")}
              value={sectionFilter}
              onChange={(e) => setSectionFilter(e.target.value)}
              className={SELECT_CLASS}
            >
              <option value="">{t("All sections")}</option>
              {sections.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          ) : null}

          <div className="flex w-full flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <span>{t("CQ")}</span>
              <Input
                type="number"
                min={0}
                max={500}
                disabled={disabled}
                value={cqFullMarks}
                onChange={(e) => setCqFullMarks(e.target.value)}
                className="h-9 w-20 border-border bg-white text-center"
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <span>{t("MCQ")}</span>
              <Input
                type="number"
                min={0}
                max={500}
                disabled={disabled}
                value={mcqFullMarks}
                onChange={(e) => setMcqFullMarks(e.target.value)}
                className="h-9 w-20 border-border bg-white text-center"
              />
            </label>
            <div className="flex h-9 items-center gap-1.5 rounded-full border border-border/70 bg-surface/60 px-3 text-xs font-semibold text-foreground">
              <span className="font-medium text-muted-foreground">{t("Total")}:</span>
              <span className="tabular-nums">{parsedFullMarks}</span>
            </div>
            <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border border-border/70 bg-background px-3 text-xs font-medium select-none">
              <input
                type="checkbox"
                disabled={disabled}
                checked={separatePass}
                onChange={(e) => setSeparatePass(e.target.checked)}
                className="accent-foreground"
              />
              {t("Separate pass (CQ & MCQ)")}
            </label>
          </div>
        </div>
      </Card>

      <Card>
        <CardContent className="p-0">
          {visibleRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">
              {t("No active students in the source class.")}
            </p>
          ) : (
            <div className="max-h-[70vh] overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 z-10 border-b border-border/70 bg-surface text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-3 font-medium">{t("Roll")}</th>
                    <th className="px-3 py-3 font-medium">{t("Student name")}</th>
                    <th className="px-3 py-3 font-medium">{t("CQ")}</th>
                    <th className="px-3 py-3 font-medium">{t("MCQ marks")}</th>
                    <th className="px-3 py-3 font-medium">{t("Practical")}</th>
                    <th className="px-3 py-3 font-medium">{t("Absent")}</th>
                    <th className="px-3 py-3 font-medium">
                      <label className="flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          disabled={disabled || visibleRows.length === 0}
                          checked={allOptionalSelected}
                          onChange={(e) => toggleAllOptional(e.target.checked)}
                          className="size-4 accent-[var(--brand)]"
                        />
                        <span>{t("Optional subject")}</span>
                      </label>
                    </th>
                    <th className="px-3 py-3 font-medium">{t("Obtained")}</th>
                    <th className="px-3 py-3 font-medium">{t("Grade")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {visibleRows.map((row) => {
                    const preview = evaluateSubjectMark(
                      {
                        subjectId: selectedSubjectId,
                        subjectName: "",
                        cqMarks: row.cqMarks,
                        mcqMarks: row.mcqMarks,
                        practicalMarks: row.practicalMarks,
                        cqFullMarks: parsedCqFullMarks,
                        mcqFullMarks: parsedMcqFullMarks,
                        obtainedMarks: row.obtainedMarks,
                        fullMarks: parsedFullMarks,
                        isOptional: row.isOptional,
                        isAbsent: row.isAbsent,
                      },
                      {
                        separatePass,
                        passMarkPercent: passMarkDraft,
                        gpaScale: gpaDraft,
                      },
                    );
                    return (
                      <tr key={row.enrollmentId} className="hover:bg-surface/40">
                        <td className="px-3 py-2 font-semibold tabular-nums">
                          {row.rollNumber}
                          {row.section ? (
                            <span className="ml-1 text-xs font-normal text-muted-foreground">
                              ({row.section})
                            </span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2">
                          <p className="font-medium">{row.name}</p>
                          {row.nameBn ? (
                            <p className="font-bengali text-xs text-muted-foreground">
                              {row.nameBn}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-2">
                          <Input
                            type="number"
                            min={0}
                            step="0.5"
                            placeholder="0"
                            disabled={disabled || row.isAbsent}
                            value={row.cqMarks ?? ""}
                            onChange={(e) =>
                              updateRow(row.enrollmentId, {
                                cqMarks: parseNum(e.target.value),
                              })
                            }
                            className="h-9 w-20 border-border bg-white text-center"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <Input
                            type="number"
                            min={0}
                            step="0.5"
                            placeholder="0"
                            disabled={disabled || row.isAbsent}
                            value={row.mcqMarks ?? ""}
                            onChange={(e) =>
                              updateRow(row.enrollmentId, {
                                mcqMarks: parseNum(e.target.value),
                              })
                            }
                            className="h-9 w-20 border-border bg-white text-center"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <Input
                            type="number"
                            min={0}
                            step="0.5"
                            placeholder="0"
                            disabled={disabled || row.isAbsent}
                            value={row.practicalMarks ?? ""}
                            onChange={(e) =>
                              updateRow(row.enrollmentId, {
                                practicalMarks: parseNum(e.target.value),
                              })
                            }
                            className="h-9 w-20 border-border bg-white text-center"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            disabled={disabled}
                            checked={row.isAbsent}
                            onChange={(e) =>
                              updateRow(row.enrollmentId, {
                                isAbsent: e.target.checked,
                              })
                            }
                            className="size-4 accent-[var(--brand)]"
                          />
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            disabled={disabled}
                            checked={row.isOptional}
                            onChange={(e) =>
                              updateRow(row.enrollmentId, {
                                isOptional: e.target.checked,
                              })
                            }
                            className="size-4 accent-[var(--brand)]"
                          />
                        </td>
                        <td className="px-3 py-2 font-semibold tabular-nums">
                          {preview.obtainedMarks} / {parsedFullMarks}
                        </td>
                        <td className="px-3 py-2">
                          <Badge
                            variant={preview.passed ? "success" : "danger"}
                          >
                            {preview.grade} ({preview.gpa.toFixed(1)})
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={pasteOpen} onOpenChange={setPasteOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("Bulk import")}</DialogTitle>
            <DialogDescription>
              {t("Paste marks (Roll, CQ, MCQ, Practical or Total)")}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={8}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={"1, 52, 24, 0\n2, 48, 21, 0"}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setPasteOpen(false)}>
              {t("Cancel")}
            </Button>
            <Button variant="brand" onClick={applyPastedMarks}>
              {t("Apply pasted marks")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modern GPA Scale Modal */}
      <Dialog open={gpaOpen} onOpenChange={setGpaOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto border-border/80 bg-white sm:max-w-xl">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand">
                <Settings className="size-5" />
              </span>
              <div>
                <DialogTitle>{t("GPA scale settings")}</DialogTitle>
                <DialogDescription>
                  {t("Customize mark ranges, letter grades, and grade points for this exam.")}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-muted/20 px-4 py-3">
              <div>
                <div className="text-sm font-medium">{t("Pass mark (%)")}</div>
                <div className="text-xs text-muted-foreground">
                  {t("Minimum percentage required to pass a subject.")}
                </div>
              </div>
              <Input
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={passMarkDraft}
                onChange={(e) =>
                  setPassMarkDraft(
                    Math.max(0, Math.min(100, Number.parseFloat(e.target.value) || 0)),
                  )
                }
                className="h-9 w-24 rounded-lg bg-white text-center font-semibold tabular-nums"
              />
            </div>

            <div className="overflow-hidden rounded-xl border border-border/80">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border/70 bg-muted/30 text-left text-xs font-medium text-muted-foreground">
                    <th className="px-3.5 py-2.5">{t("Min marks (%)")}</th>
                    <th className="px-3.5 py-2.5">{t("Range")}</th>
                    <th className="px-3.5 py-2.5">{t("Letter Grade")}</th>
                    <th className="px-3.5 py-2.5">{t("Grade Point")}</th>
                    <th className="w-10 px-2 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {(() => {
                    const sorted = [...gpaDraft].sort((a, b) => b.minPct - a.minPct);
                    return sorted.map((band, idx) => {
                      const maxPct = idx === 0 ? 100 : Math.max(band.minPct, sorted[idx - 1].minPct - 1);
                      const updateRow = (patch: Partial<GpaScaleBand>) => {
                        setGpaDraft((prev) =>
                          prev.map((row) =>
                            row === band ? { ...row, ...patch } : row,
                          ),
                        );
                      };
                      return (
                        <tr key={`${idx}-${band.grade}`} className="hover:bg-muted/15">
                          <td className="px-3.5 py-2">
                            <Input
                              type="number"
                              min={0}
                              max={100}
                              value={band.minPct}
                              onChange={(e) =>
                                updateRow({
                                  minPct: Math.max(
                                    0,
                                    Math.min(100, Number.parseFloat(e.target.value) || 0),
                                  ),
                                })
                              }
                              className="h-8 w-20 rounded-lg bg-white text-center tabular-nums"
                            />
                          </td>
                          <td className="px-3.5 py-2 text-xs font-medium text-muted-foreground tabular-nums">
                            {band.minPct}–{maxPct}%
                          </td>
                          <td className="px-3.5 py-2">
                            <Input
                              value={band.grade}
                              maxLength={8}
                              onChange={(e) => updateRow({ grade: e.target.value })}
                              className="h-8 w-20 rounded-lg bg-white text-center font-semibold"
                            />
                          </td>
                          <td className="px-3.5 py-2">
                            <Input
                              type="number"
                              min={0}
                              max={10}
                              step="0.1"
                              value={band.gpa}
                              onChange={(e) =>
                                updateRow({
                                  gpa: Math.max(
                                    0,
                                    Math.min(10, Number.parseFloat(e.target.value) || 0),
                                  ),
                                })
                              }
                              className="h-8 w-20 rounded-lg bg-white text-center tabular-nums"
                            />
                          </td>
                          <td className="px-2 py-2 text-right">
                            {sorted.length > 2 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setGpaDraft((prev) => prev.filter((r) => r !== band))
                                }
                                aria-label={t("Remove")}
                                className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-lg"
                onClick={() =>
                  setGpaDraft((prev) => [
                    ...prev,
                    { minPct: 33, grade: "D", gpa: 1.0 },
                  ])
                }
              >
                <Plus className="size-3.5" />
                {t("Add grade")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="rounded-lg text-xs text-muted-foreground"
                onClick={() => {
                  setGpaDraft(GPA_SCALE);
                  setPassMarkDraft(33);
                }}
              >
                <RotateCcw className="size-3.5" />
                {t("Reset default")}
              </Button>
            </div>
          </div>

          <DialogFooter className="border-t border-border/60 pt-4">
            <Button
              variant="outline"
              onClick={() => setGpaOpen(false)}
              disabled={savingGpa}
            >
              {t("Cancel")}
            </Button>
            <Button
              variant="brand"
              onClick={handleSaveGpaScale}
              disabled={savingGpa}
            >
              {savingGpa ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              {t("Save GPA scale")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
