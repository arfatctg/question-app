"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, Loader2, Lock, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/client";
import type { PaperType } from "@prisma/client";
import { emptyActionState } from "@/lib/form-state";
import { isPrimaryLevel } from "@/lib/group-kinds";
import {
  isClassInPlanScope,
  isSubjectPairInPlanScope,
  type PlanClassScope,
} from "@/lib/plan-pricing";
import { cn } from "@/lib/utils";
import { createExam, updateExam } from "./exam-actions";

export type ExamOption = { id: string; name: string; level?: number | null };

export type ExamDialogValues = {
  id: string;
  name: string;
  nameBn: string | null;
  description: string | null;
  examTypeId: string | null;
  academicYear: string | null;
  countsForResult?: boolean;
  weightage?: number;
  separatePass?: boolean;
  startDate: string;
  endDate: string;
  statusMode: "AUTO" | "SCHEDULED" | "RUNNING" | "COMPLETED";
  slots: { classId: string; subjectId: string; paperType: PaperType }[];
};

type ExamDialogProps = {
  mode: "create" | "edit";
  trigger: React.ReactNode;
  classes: ExamOption[];
  subjects: ExamOption[];
  pairs: { classId: string; subjectId: string }[];
  examTypes: ExamOption[];
  planScope: PlanClassScope;
  exam?: ExamDialogValues;
};

const controlClass = "h-9 rounded-xl px-3.5 text-sm";

export function ExamDialog({
  mode,
  trigger,
  classes,
  subjects,
  pairs,
  examTypes,
  planScope,
  exam,
}: ExamDialogProps) {
  const t = useT();
  const [open, setOpen] = React.useState(false);
  const [instance, setInstance] = React.useState(0);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setInstance((value) => value + 1);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="flex max-h-[92vh] max-w-5xl flex-col gap-0 overflow-hidden rounded-3xl p-0">
        <DialogHeader className="shrink-0 gap-1 border-b border-border px-6 py-4 pr-14">
          <DialogTitle className="text-lg font-bold md:text-xl">
            {mode === "create" ? t("New Exam Create") : t("Edit Exam")}
          </DialogTitle>
          <DialogDescription>
            {t(
              "Pick the classes and subjects this exam covers. Each checked subject creates paper slots based on selected paper types.",
            )}
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <ExamForm
            key={instance}
            mode={mode}
            exam={exam}
            classes={classes}
            subjects={subjects}
            pairs={pairs}
            examTypes={examTypes}
            planScope={planScope}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ExamForm({
  mode,
  exam,
  classes,
  subjects,
  pairs,
  examTypes,
  planScope,
  onClose,
}: Omit<ExamDialogProps, "trigger"> & { onClose: () => void }) {
  const t = useT();
  const [state, formAction, pending] = React.useActionState(
    mode === "create" ? createExam : updateExam,
    emptyActionState,
  );

  const validPairs = React.useMemo(
    () => new Set(pairs.map((pair) => `${pair.classId}:${pair.subjectId}`)),
    [pairs],
  );

  const classById = React.useMemo(
    () => new Map(classes.map((item) => [item.id, item.name])),
    [classes],
  );

  const classObjectById = React.useMemo(
    () => new Map(classes.map((item) => [item.id, item])),
    [classes],
  );

  const allowedClassIdSet = React.useMemo(
    () =>
      new Set(
        classes
          .filter((item) => isClassInPlanScope(planScope, item))
          .map((item) => item.id),
      ),
    [classes, planScope],
  );

  const unlockedClasses = React.useMemo(
    () => classes.filter((item) => allowedClassIdSet.has(item.id)),
    [classes, allowedClassIdSet],
  );

  const unlockedPrimaryClassIds = React.useMemo(
    () =>
      unlockedClasses
        .filter((item) => isPrimaryLevel(item.level))
        .map((item) => item.id),
    [unlockedClasses],
  );

  const unlockedClassIds = React.useMemo(
    () => unlockedClasses.map((item) => item.id),
    [unlockedClasses],
  );

  const hasLockedClasses = unlockedClasses.length < classes.length;

  const primaryClassIds = React.useMemo(
    () =>
      new Set(
        classes
          .filter((item) => isPrimaryLevel(item.level))
          .map((item) => item.id),
      ),
    [classes],
  );

  const totalSubjectsByClass = React.useMemo(() => {
    const totals = new Map<string, number>();
    for (const pair of pairs) {
      totals.set(pair.classId, (totals.get(pair.classId) ?? 0) + 1);
    }
    return totals;
  }, [pairs]);

  const initialCells = React.useMemo(() => {
    const map = new Map<string, { classId: string; subjectId: string }>();
    for (const slot of exam?.slots ?? []) {
      map.set(`${slot.classId}:${slot.subjectId}`, {
        classId: slot.classId,
        subjectId: slot.subjectId,
      });
    }
    return map;
  }, [exam]);

  const initialClasses = React.useMemo(
    () => [...new Set([...initialCells.values()].map((cell) => cell.classId))],
    [initialCells],
  );

  const initialPaperTypes = React.useMemo<PaperType[]>(() => {
    const seen = new Set<PaperType>();
    for (const slot of exam?.slots ?? []) seen.add(slot.paperType);
    return seen.size ? [...seen] : ["CQ", "MCQ"];
  }, [exam]);

  // Existing primary slots that carry only MIXED mean CQ/MCQ are kept out of
  // primary classes; an exam with mixed primary slots starts with the option off.
  const initialPrimaryOnly = React.useMemo(() => {
    let sawPrimary = false;
    let sawMixed = false;
    for (const slot of exam?.slots ?? []) {
      if (!primaryClassIds.has(slot.classId)) continue;
      sawPrimary = true;
      if (slot.paperType === "MIXED") sawMixed = true;
      if (slot.paperType === "CQ" || slot.paperType === "MCQ") return false;
    }
    return sawPrimary && sawMixed;
  }, [exam, primaryClassIds]);

  const [selectedClasses, setSelectedClasses] = React.useState<string[]>(
    initialClasses,
  );
  const [cells, setCells] = React.useState(initialCells);
  const [paperTypes, setPaperTypes] =
    React.useState<PaperType[]>(initialPaperTypes);
  const [primaryOnly, setPrimaryOnly] = React.useState(initialPrimaryOnly);
  const [inspectedClassId, setInspectedClassId] = React.useState<string | null>(
    initialClasses[0] ?? null,
  );
  const [subjectQuery, setSubjectQuery] = React.useState("");

  React.useEffect(() => {
    if (state.success) {
      toast.success(state.success);
      onClose();
    }
    if (state.error) toast.error(state.error);
  }, [state, onClose]);

  const subjectsForClass = React.useCallback(
    (classId: string) =>
      subjects.filter((subject) =>
        validPairs.has(`${classId}:${subject.id}`),
      ),
    [subjects, validPairs],
  );

  const allowedSubjectsForClass = React.useCallback(
    (classId: string) => {
      const cls = classObjectById.get(classId);
      if (!cls) return [];
      return subjectsForClass(classId).filter((subject) =>
        isSubjectPairInPlanScope(planScope, cls, subject.id),
      );
    },
    [classObjectById, planScope, subjectsForClass],
  );

  const inspectedClass =
    inspectedClassId && selectedClasses.includes(inspectedClassId)
      ? inspectedClassId
      : (selectedClasses[0] ?? null);

  const inspectedSubjects = React.useMemo(
    () => (inspectedClass ? subjectsForClass(inspectedClass) : []),
    [inspectedClass, subjectsForClass],
  );

  const needle = subjectQuery.trim().toLowerCase();
  const visibleSubjects = needle
    ? inspectedSubjects.filter((subject) =>
        subject.name.toLowerCase().includes(needle),
      )
    : inspectedSubjects;

  const selectedByClass = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const cell of cells.values()) {
      counts.set(cell.classId, (counts.get(cell.classId) ?? 0) + 1);
    }
    return counts;
  }, [cells]);

  function prunePaperTypes(classIds: string[]) {
    if (classIds.some((id) => primaryClassIds.has(id))) return;
    setPaperTypes((current) => current.filter((type) => type !== "MIXED"));
    setPrimaryOnly(false);
  }

  function toggleClass(classId: string) {
    if (!allowedClassIdSet.has(classId)) return;
    const removing = selectedClasses.includes(classId);
    if (removing) {
      const next = selectedClasses.filter((item) => item !== classId);
      setSelectedClasses(next);
      prunePaperTypes(next);
      setCells((existing) => {
        const map = new Map(existing);
        for (const key of map.keys()) {
          if (key.startsWith(`${classId}:`)) map.delete(key);
        }
        return map;
      });
      return;
    }

    setSelectedClasses([...selectedClasses, classId]);
    setInspectedClassId(classId);
    setCells((existing) => {
      const map = new Map(existing);
      for (const subject of allowedSubjectsForClass(classId)) {
        map.set(`${classId}:${subject.id}`, { classId, subjectId: subject.id });
      }
      return map;
    });
  }

  // Helpers replace the class set but keep subjects already chosen for the
  // classes they keep; newly added classes start with every unlocked subject checked.
  function selectClasses(nextIds: string[]) {
    const allowedNext = nextIds.filter((id) => allowedClassIdSet.has(id));
    const preservedLocked =
      mode === "edit"
        ? selectedClasses.filter((id) => !allowedClassIdSet.has(id))
        : [];
    const finalIds = [...new Set([...preservedLocked, ...allowedNext])];
    setSelectedClasses(finalIds);
    setInspectedClassId(allowedNext[0] ?? finalIds[0] ?? null);
    prunePaperTypes(finalIds);
    setCells((existing) => {
      const map = new Map<string, { classId: string; subjectId: string }>();
      for (const [key, cell] of existing) {
        if (finalIds.includes(cell.classId)) map.set(key, cell);
      }
      for (const classId of allowedNext) {
        if (selectedClasses.includes(classId)) continue;
        for (const subject of allowedSubjectsForClass(classId)) {
          map.set(`${classId}:${subject.id}`, {
            classId,
            subjectId: subject.id,
          });
        }
      }
      return map;
    });
  }

  function toggleCell(classId: string, subjectId: string, checked: boolean) {
    const cls = classObjectById.get(classId);
    if (checked && (!cls || !isSubjectPairInPlanScope(planScope, cls, subjectId))) {
      return;
    }
    setCells((current) => {
      const next = new Map(current);
      const key = `${classId}:${subjectId}`;
      if (checked) next.set(key, { classId, subjectId });
      else next.delete(key);
      return next;
    });
  }

  function toggleAllSubjects() {
    if (!inspectedClass) return;
    const classId = inspectedClass;
    const list = allowedSubjectsForClass(classId);
    if (list.length === 0) return;
    const allSelected =
      list.length > 0 &&
      list.every((subject) => cells.has(`${classId}:${subject.id}`));
    setCells((current) => {
      const next = new Map(current);
      for (const subject of list) {
        const key = `${classId}:${subject.id}`;
        if (allSelected) next.delete(key);
        else next.set(key, { classId, subjectId: subject.id });
      }
      return next;
    });
  }

  function togglePaperType(type: PaperType, checked: boolean) {
    setPaperTypes((current) =>
      checked
        ? [...new Set([...current, type])]
        : current.filter((item) => item !== type),
    );
    if (type === "MIXED") setPrimaryOnly(checked);
  }

  function togglePrimaryOnly(checked: boolean) {
    setPrimaryOnly(checked);
    if (checked && !paperTypes.includes("MIXED")) {
      setPaperTypes((current) => [...new Set<PaperType>([...current, "MIXED"])]);
    }
  }

  const hasPrimaryClass = selectedClasses.some((classId) =>
    primaryClassIds.has(classId),
  );

  function typesForClass(classId: string) {
    const primary = primaryClassIds.has(classId);
    return paperTypes.filter((type) => {
      if (type === "MIXED") return primary;
      return !(primaryOnly && primary);
    });
  }

  const cellCount = cells.size;
  const slotCount = [...cells.values()].reduce(
    (sum, cell) => sum + typesForClass(cell.classId).length,
    0,
  );
  const summary = [
    t.plural(selectedClasses.length, {
      one: "{count} class",
      other: "{count} classes",
    }),
    t.plural(cellCount, {
      one: "{count} subject",
      other: "{count} subjects",
    }),
    t.plural(slotCount, {
      one: "{count} slot",
      other: "{count} slots",
    }),
  ].join(" · ");

  const orderedSelected = classes.filter((item) =>
    selectedClasses.includes(item.id),
  );

  return (
    <form action={formAction} className="flex min-h-0 flex-1 flex-col">
      {exam ? <input type="hidden" name="examId" value={exam.id} /> : null}
      <input
        type="hidden"
        name="cells"
        value={JSON.stringify([...cells.values()])}
      />
      {paperTypes.map((type) => (
        <input key={type} type="hidden" name="paperTypes" value={type} />
      ))}
      <input
        type="hidden"
        name="primaryOnly"
        value={primaryOnly ? "1" : "0"}
      />

      {state.error ? (
        <p
          role="alert"
          className="mx-6 mt-4 flex shrink-0 items-start gap-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          {state.error}
        </p>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-border overflow-y-auto lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        <div className="flex flex-col gap-4 bg-surface/40 p-6 lg:col-span-4">
          <DialogField label={t("Exam name")} htmlFor="exam-name">
            <Input
              id="exam-name"
              name="name"
              defaultValue={exam?.name ?? ""}
              placeholder={t("Annual Examination 2026")}
              required
              maxLength={140}
              className={controlClass}
            />
          </DialogField>

          <DialogField label={t("Exam name in Bangla")} htmlFor="exam-name-bn">
            <Input
              id="exam-name-bn"
              name="nameBn"
              defaultValue={exam?.nameBn ?? ""}
              placeholder={t("Annual Examination 2026")}
              maxLength={140}
              className={controlClass}
            />
          </DialogField>

          <DialogField label={t("Exam type")} htmlFor="exam-type">
            <Select name="examTypeId" defaultValue={exam?.examTypeId ?? undefined}>
              <SelectTrigger id="exam-type" className={controlClass}>
                <SelectValue placeholder={t("Choose a type")} />
              </SelectTrigger>
              <SelectContent>
                {examTypes.map((type) => (
                  <SelectItem key={type.id} value={type.id}>
                    {type.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </DialogField>

          <div className="grid grid-cols-2 gap-3">
            <DialogField label={t("Start date")} htmlFor="exam-start">
              <Input
                id="exam-start"
                name="startDate"
                type="date"
                defaultValue={exam?.startDate ?? ""}
                className={cn(controlClass, "px-3 text-xs")}
              />
            </DialogField>
            <DialogField label={t("End date")} htmlFor="exam-end">
              <Input
                id="exam-end"
                name="endDate"
                type="date"
                defaultValue={exam?.endDate ?? ""}
                className={cn(controlClass, "px-3 text-xs")}
              />
            </DialogField>
          </div>

          <DialogField
            label={t("Status")}
            htmlFor="exam-status"
            hint={t("Automatic follows the start and end dates.")}
          >
            <Select name="statusMode" defaultValue={exam?.statusMode ?? "AUTO"}>
              <SelectTrigger id="exam-status" className={controlClass}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="AUTO">
                  {t("Automatic (from dates)")}
                </SelectItem>
                <SelectItem value="SCHEDULED">{t("Scheduled")}</SelectItem>
                <SelectItem value="RUNNING">{t("Running")}</SelectItem>
                <SelectItem value="COMPLETED">{t("Completed")}</SelectItem>
              </SelectContent>
            </Select>
          </DialogField>

          <DialogField label={t("Academic year")} htmlFor="exam-year">
            <Input
              id="exam-year"
              name="academicYear"
              defaultValue={exam?.academicYear ?? ""}
              placeholder="2026"
              maxLength={20}
              className={controlClass}
            />
          </DialogField>

          <DialogField label={t("Description")} htmlFor="exam-description">
            <Textarea
              id="exam-description"
              name="description"
              defaultValue={exam?.description ?? ""}
              placeholder={t("Notes for staff")}
              maxLength={400}
              rows={2}
              className="min-h-16 rounded-xl px-3.5 py-2 text-sm"
            />
          </DialogField>

          <div className="flex flex-col gap-2 rounded-2xl border border-border/70 bg-white p-3.5 text-xs">
            <input type="hidden" name="countsForResult" value="0" />
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                name="countsForResult"
                value="1"
                defaultChecked={exam?.countsForResult ?? true}
                className="mt-0.5 size-4 accent-[var(--brand)]"
              />
              <span>
                <span className="block font-medium text-foreground">
                  {t("Counts toward final result")}
                </span>
                <span className="text-muted-foreground">
                  {t("Turn off for class tests or practice exams.")}
                </span>
              </span>
            </label>
            <input type="hidden" name="separatePass" value="0" />
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                name="separatePass"
                value="1"
                defaultChecked={exam?.separatePass ?? false}
                className="mt-0.5 size-4 accent-[var(--brand)]"
              />
              <span>
                <span className="block font-medium text-foreground">
                  {t("Separate CQ & MCQ pass")}
                </span>
                <span className="text-muted-foreground">
                  {t("Require 33% in both CQ and MCQ separately.")}
                </span>
              </span>
            </label>
            <label className="flex items-center justify-between gap-2 pt-1">
              <span className="font-medium text-foreground">
                {t("Weightage (%)")}
              </span>
              <Input
                type="number"
                name="weightage"
                min={1}
                max={100}
                step={1}
                defaultValue={exam?.weightage ?? 100}
                className="h-8 w-20 rounded-lg px-2 text-center text-xs"
              />
            </label>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-5 p-6 lg:col-span-8">
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-foreground">
                  {t("Classes")}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {t(
                    "Click a class to toggle it, then pick its subjects below.",
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  disabled={unlockedPrimaryClassIds.length === 0}
                  onClick={() => selectClasses(unlockedPrimaryClassIds)}
                  className="font-semibold text-brand-700 hover:underline disabled:cursor-not-allowed disabled:opacity-40 disabled:no-underline"
                >
                  {t("Class Play–5")}
                </button>
                <span className="text-border">|</span>
                <button
                  type="button"
                  disabled={unlockedClassIds.length === 0}
                  onClick={() => selectClasses(unlockedClassIds)}
                  className="font-semibold text-foreground hover:underline disabled:cursor-not-allowed disabled:opacity-40 disabled:no-underline"
                >
                  {t("Select all")}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {classes.map((item) => {
                const locked = !allowedClassIdSet.has(item.id);
                const active = selectedClasses.includes(item.id);
                const selected = selectedByClass.get(item.id) ?? 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={locked}
                    aria-pressed={active}
                    title={
                      locked
                        ? planScope.noActivePlan
                          ? t("No active plan. Activate a plan to unlock classes.")
                          : t("Not included in your current plan. Upgrade to unlock.")
                        : undefined
                    }
                    onClick={() => toggleClass(item.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition",
                      locked
                        ? "cursor-not-allowed border-border/70 bg-surface/60 text-muted-foreground/55 opacity-75"
                        : active
                          ? "border-brand bg-brand text-brand-foreground"
                          : "border-border bg-surface text-muted-foreground hover:bg-surface-alt",
                    )}
                  >
                    {locked ? (
                      <Lock className="size-3 shrink-0" aria-hidden="true" />
                    ) : null}
                    {item.name}
                    {active && !locked ? (
                      <span className="rounded-full bg-white/20 px-1.5 text-[10px] tabular-nums">
                        {selected}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {planScope.noActivePlan ? (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="size-3.5 shrink-0" aria-hidden="true" />
                  {t(
                    "No active plan found. Activate a plan or trial to unlock classes.",
                  )}
                </span>
                <Link
                  href="/settings/subscription"
                  className="font-semibold underline underline-offset-2 hover:text-amber-950"
                >
                  {t("View plans")}
                </Link>
              </div>
            ) : hasLockedClasses ? (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-surface/60 px-3 py-1.5 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="size-3 shrink-0" aria-hidden="true" />
                  {t("Locked classes are outside your current plan.")}
                </span>
                <Link
                  href="/settings/subscription"
                  className="font-semibold text-brand-700 hover:underline"
                >
                  {t("Upgrade plan")}
                </Link>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-surface/60 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {(["CQ", "MCQ"] as const).map((type) => (
                <label
                  key={type}
                  className="inline-flex cursor-pointer items-center gap-2 font-semibold text-foreground select-none"
                >
                  <Checkbox
                    className="size-4 rounded-[4px] data-[state=checked]:border-brand data-[state=checked]:bg-brand"
                    checked={paperTypes.includes(type)}
                    onCheckedChange={(checked) =>
                      togglePaperType(type, checked === true)
                    }
                  />
                  {t("{type} paper", { type })}
                </label>
              ))}
              <label
                className={cn(
                  "inline-flex items-center gap-2 font-semibold select-none",
                  hasPrimaryClass
                    ? "cursor-pointer text-foreground"
                    : "cursor-not-allowed text-muted-foreground/60",
                )}
              >
                <Checkbox
                  className="size-4 rounded-[4px] data-[state=checked]:border-brand data-[state=checked]:bg-brand"
                  checked={paperTypes.includes("MIXED")}
                  disabled={!hasPrimaryClass}
                  onCheckedChange={(checked) =>
                    togglePaperType("MIXED", checked === true)
                  }
                />
                {t("Primary (class Play–5)")}
              </label>
              {hasPrimaryClass &&
              paperTypes.includes("MIXED") &&
              (paperTypes.includes("CQ") || paperTypes.includes("MCQ")) ? (
                <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-foreground select-none">
                  <Checkbox
                    className="size-4 rounded-[4px] data-[state=checked]:border-brand data-[state=checked]:bg-brand"
                    checked={primaryOnly}
                    onCheckedChange={(checked) =>
                      togglePrimaryOnly(checked === true)
                    }
                  />
                  {t("Exclude CQ and MCQ for class Play–5")}
                </label>
              ) : null}
            </div>
            <span className="font-semibold text-foreground tabular-nums">
              {summary}
            </span>
          </div>

          <div className="flex min-h-[300px] flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/60 px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  {t("Subjects for:")}
                </span>
                <select
                  value={inspectedClass ?? ""}
                  onChange={(event) =>
                    setInspectedClassId(event.target.value || null)
                  }
                  disabled={!orderedSelected.length}
                  className="rounded-lg border border-border bg-white px-2.5 py-1 text-xs font-bold text-foreground outline-none focus:border-brand disabled:opacity-50"
                >
                  {orderedSelected.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({selectedByClass.get(item.id) ?? 0}/
                      {totalSubjectsByClass.get(item.id) ?? 0})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    value={subjectQuery}
                    onChange={(event) => setSubjectQuery(event.target.value)}
                    placeholder={t("Search subject…")}
                    aria-label={t("Search subject…")}
                    className="h-8 w-36 rounded-lg pr-2.5 pl-7 text-xs sm:w-44"
                  />
                </div>
                <button
                  type="button"
                  onClick={toggleAllSubjects}
                  disabled={!inspectedClass}
                  title={
                    inspectedClass
                      ? t("Toggle every subject of {class}", {
                          class:
                            classById.get(inspectedClass) ?? t("Class"),
                        })
                      : undefined
                  }
                  className="rounded-lg border border-border bg-white px-2.5 py-1 text-xs font-semibold text-foreground transition hover:bg-surface disabled:opacity-50"
                >
                  {t("Toggle all")}
                </button>
              </div>
            </div>

            {!selectedClasses.length ? (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">
                {planScope.noActivePlan
                  ? t(
                      "No active plan found. Activate a plan or trial to unlock classes.",
                    )
                  : unlockedClassIds.length === 0
                    ? t("Locked classes are outside your current plan.")
                    : t("Select at least one class to load its subjects.")}
              </p>
            ) : !inspectedSubjects.length ? (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">
                {t(
                  "This class has no subjects mapped yet. Add them under Taxonomy first.",
                )}
              </p>
            ) : !visibleSubjects.length ? (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">
                {t("No subjects match your search.")}
              </p>
            ) : (
              <div className="grid max-h-64 grid-cols-1 gap-2 overflow-y-auto p-4 sm:grid-cols-2">
                {visibleSubjects.map((subject) => {
                  const key = `${inspectedClass}:${subject.id}`;
                  const checked = cells.has(key);
                  const inspectedObj = inspectedClass
                    ? classObjectById.get(inspectedClass)
                    : undefined;
                  const subjectLocked = inspectedObj
                    ? !isSubjectPairInPlanScope(planScope, inspectedObj, subject.id)
                    : false;
                  return (
                    <label
                      key={subject.id}
                      title={
                        subjectLocked
                          ? t("Not included in your current plan.")
                          : undefined
                      }
                      className={cn(
                        "flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition select-none",
                        subjectLocked
                          ? "cursor-not-allowed border-border/60 bg-surface/50 text-muted-foreground/60 opacity-75"
                          : checked
                            ? "cursor-pointer border-brand/40 bg-brand-50/60 font-medium text-foreground"
                            : "cursor-pointer border-border/80 bg-white text-muted-foreground hover:border-border",
                      )}
                    >
                      <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                        {subjectLocked ? (
                          <Lock className="size-3 shrink-0" aria-hidden="true" />
                        ) : null}
                        <span className="truncate">{subject.name}</span>
                      </span>
                      <Checkbox
                        className="size-4 shrink-0 rounded-[4px] data-[state=checked]:border-brand data-[state=checked]:bg-brand"
                        checked={checked}
                        disabled={subjectLocked}
                        onCheckedChange={(next) =>
                          toggleCell(inspectedClass!, subject.id, next === true)
                        }
                        aria-label={t("{subject} for {class}", {
                          subject: subject.name,
                          class: classById.get(inspectedClass!) ?? t("class"),
                        })}
                      />
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-surface/50 px-6 py-3.5">
        <p className="text-xs font-semibold text-foreground sm:text-sm">
          {t("Summary")}:{" "}
          <span className="tabular-nums">{summary}</span>
        </p>
        <div className="flex items-center gap-2.5">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button
            type="submit"
            variant="brand"
            size="sm"
            disabled={pending || cellCount === 0 || slotCount === 0}
          >
            {pending ? <Loader2 className="animate-spin" /> : null}
            {pending
              ? t("Saving…")
              : mode === "create"
                ? t("Create")
                : t("Save changes")}
          </Button>
        </div>
      </div>
    </form>
  );
}

function DialogField({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={htmlFor}
        className="text-xs font-semibold text-foreground"
      >
        {label}
      </label>
      {children}
      {hint ? (
        <p className="text-[11px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}
