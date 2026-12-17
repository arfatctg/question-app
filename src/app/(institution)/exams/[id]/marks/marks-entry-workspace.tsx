"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ClipboardPaste,
  Loader2,
  Lock,
  Save,
  Unlock,
} from "lucide-react";
import { toast } from "sonner";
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
import { saveExamMarks, toggleExamResultsLock } from "@/lib/result-actions";
import { evaluateSubjectMark } from "@/lib/results";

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
  obtainedMarks: number;
  fullMarks: number;
  isOptional: boolean;
  isAbsent: boolean;
  remarks: string;
};

const SELECT_CLASS =
  "h-10 rounded-xl border border-border/70 bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/25";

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
  const [sectionFilter, setSectionFilter] = React.useState("");
  const [fullMarks, setFullMarks] = React.useState(
    String(students[0]?.fullMarks ?? defaultFullMarks),
  );
  const [rows, setRows] = React.useState<StudentMarkRow[]>(students);
  const [saving, setSaving] = React.useState(false);
  const [pasteOpen, setPasteOpen] = React.useState(false);
  const [pasteText, setPasteText] = React.useState("");

  React.useEffect(() => {
    setRows(students);
    setFullMarks(String(students[0]?.fullMarks ?? defaultFullMarks));
  }, [students, defaultFullMarks]);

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

  const parsedFullMarks = Math.max(1, Number.parseFloat(fullMarks) || 100);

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
        rows: rows.map((r) => ({
          enrollmentId: r.enrollmentId,
          cqMarks: r.cqMarks,
          mcqMarks: r.mcqMarks,
          practicalMarks: r.practicalMarks,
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
    <div className="flex flex-col gap-5">
      <Link
        href={`/exams/${exam.id}`}
        className="flex w-fit items-center gap-2 text-sm text-muted-foreground transition hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {exam.name}
      </Link>

      <PageHeader
        title={t("Bulk marks entry")}
        description={`${exam.name} · ${exam.academicYear}`}
        actions={
          canManage ? (
            <div className="flex flex-wrap items-center gap-2">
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

          <label className="ml-auto flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <span>{t("Full marks")}</span>
            <Input
              type="number"
              min={1}
              max={500}
              disabled={disabled}
              value={fullMarks}
              onChange={(e) => setFullMarks(e.target.value)}
              className="h-9 w-20 border-border bg-white text-center"
            />
          </label>
        </div>
      </Card>

      <Card>
        <CardContent className="p-0">
          {visibleRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">
              {t("No active students in the source class.")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border/70 bg-surface/60 text-xs text-muted-foreground">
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
                        obtainedMarks: row.obtainedMarks,
                        fullMarks: parsedFullMarks,
                        isOptional: row.isOptional,
                        isAbsent: row.isAbsent,
                      },
                      {
                        separatePass: exam.separatePass,
                        passMarkPercent: exam.passMarkPercent,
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
    </div>
  );
}
