"use client";

import * as React from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import { Field, FormGrid } from "@/components/master/form-fields";
import { useT } from "@/i18n/client";
import type { PaperType } from "@prisma/client";
import { emptyActionState } from "@/lib/form-state";
import { isPrimaryLevel } from "@/lib/group-kinds";
import { createExam, updateExam } from "./exam-actions";

export type ExamOption = { id: string; name: string; level?: number | null };

export type ExamDialogValues = {
  id: string;
  name: string;
  nameBn: string | null;
  description: string | null;
  examTypeId: string | null;
  academicYear: string | null;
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
  exam?: ExamDialogValues;
};

export function ExamDialog({
  mode,
  trigger,
  classes,
  subjects,
  pairs,
  examTypes,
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
      <DialogContent className="max-w-5xl">
        <DialogHeader>
          <DialogTitle>
            {mode === "create" ? t("New Exam Create") : t("Edit Exam")}
          </DialogTitle>
          <DialogDescription>
            {t(
              "Pick the classes and subjects this exam covers. Each checked cell becomes a paper slot.",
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

  const initialPaperTypes = React.useMemo(() => {
    const seen = new Set<string>();
    for (const slot of exam?.slots ?? []) seen.add(slot.paperType);
    return seen.size ? [...seen] : ["CQ", "MCQ"];
  }, [exam]);

  const [selectedClasses, setSelectedClasses] = React.useState<string[]>(
    initialClasses,
  );
  const [cells, setCells] = React.useState(initialCells);
  const [paperTypes, setPaperTypes] = React.useState<string[]>(initialPaperTypes);

  React.useEffect(() => {
    if (state.success) {
      toast.success(state.success);
      onClose();
    }
    if (state.error) toast.error(state.error);
  }, [state, onClose]);

  const classById = React.useMemo(
    () => new Map(classes.map((item) => [item.id, item.name])),
    [classes],
  );

  const primaryClassIds = React.useMemo(
    () =>
      new Set(
        classes.filter((item) => isPrimaryLevel(item.level)).map((item) => item.id),
      ),
    [classes],
  );

  const visibleSubjects = React.useMemo(() => {
    if (!selectedClasses.length) return [];
    return subjects.filter((subject) =>
      selectedClasses.some((classId) =>
        validPairs.has(`${classId}:${subject.id}`),
      ),
    );
  }, [subjects, selectedClasses, validPairs]);

  function toggleClass(classId: string) {
    const removing = selectedClasses.includes(classId);
    const nextClasses = removing
      ? selectedClasses.filter((item) => item !== classId)
      : [...selectedClasses, classId];
    setSelectedClasses(nextClasses);
    if (removing) {
      setCells((existing) => {
        const next = new Map(existing);
        for (const key of next.keys()) {
          if (key.startsWith(`${classId}:`)) next.delete(key);
        }
        return next;
      });
    }
    // A primary paper needs a primary class; drop the choice when none is left.
    if (!nextClasses.some((id) => primaryClassIds.has(id))) {
      setPaperTypes((current) => current.filter((type) => type !== "MIXED"));
    }
  }

  function toggleCell(classId: string, subjectId: string, checked: boolean) {
    setCells((current) => {
      const next = new Map(current);
      const key = `${classId}:${subjectId}`;
      if (checked) next.set(key, { classId, subjectId });
      else next.delete(key);
      return next;
    });
  }

  function selectColumn(classId: string) {
    const validSubjects = visibleSubjects.filter((subject) =>
      validPairs.has(`${classId}:${subject.id}`),
    );
    const allSelected = validSubjects.every((subject) =>
      cells.has(`${classId}:${subject.id}`),
    );
    setCells((current) => {
      const next = new Map(current);
      for (const subject of validSubjects) {
        const key = `${classId}:${subject.id}`;
        if (allSelected) next.delete(key);
        else next.set(key, { classId, subjectId: subject.id });
      }
      return next;
    });
  }

  function togglePaperType(type: string, checked: boolean) {
    setPaperTypes((current) => {
      if (checked) return [...new Set([...current, type])];
      return current.filter((item) => item !== type);
    });
  }

  const cellCount = cells.size;
  const hasPrimaryCell = [...cells.keys()].some((key) =>
    primaryClassIds.has(key.slice(0, key.indexOf(":"))),
  );
  const slotCount = [...cells.values()].reduce(
    (sum, cell) =>
      sum +
      paperTypes.filter(
        (type) => type !== "MIXED" || primaryClassIds.has(cell.classId),
      ).length,
    0,
  );

  return (
    <form action={formAction} className="flex flex-col gap-5">
      {exam ? <input type="hidden" name="examId" value={exam.id} /> : null}
      <input
        type="hidden"
        name="cells"
        value={JSON.stringify([...cells.values()])}
      />
      {paperTypes.map((type) => (
        <input key={type} type="hidden" name="paperTypes" value={type} />
      ))}

      {state.error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          {state.error}
        </p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <Field label={t("Exam name")} htmlFor="exam-name">
            <Input
              id="exam-name"
              name="name"
              defaultValue={exam?.name ?? ""}
              placeholder={t("Annual Examination 2026")}
              required
              maxLength={140}
            />
          </Field>

          <Field label={t("Exam name in Bangla")} htmlFor="exam-name-bn">
            <Input
              id="exam-name-bn"
              name="nameBn"
              defaultValue={exam?.nameBn ?? ""}
              placeholder={t("Annual Examination 2026")}
              maxLength={140}
            />
          </Field>

          <Field label={t("Exam type")} htmlFor="exam-type">
            <Select name="examTypeId" defaultValue={exam?.examTypeId ?? undefined}>
              <SelectTrigger id="exam-type" className="w-full">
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
          </Field>

          <FormGrid>
            <Field label={t("Start date")} htmlFor="exam-start">
              <Input
                id="exam-start"
                name="startDate"
                type="date"
                defaultValue={exam?.startDate ?? ""}
              />
            </Field>
            <Field label={t("End date")} htmlFor="exam-end">
              <Input
                id="exam-end"
                name="endDate"
                type="date"
                defaultValue={exam?.endDate ?? ""}
              />
            </Field>
          </FormGrid>

          <Field
            label={t("Status")}
            htmlFor="exam-status"
            hint={t("Automatic follows the start and end dates.")}
          >
            <Select name="statusMode" defaultValue={exam?.statusMode ?? "AUTO"}>
              <SelectTrigger id="exam-status" className="w-full">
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
          </Field>

          <Field label={t("Academic year")} htmlFor="exam-year">
            <Input
              id="exam-year"
              name="academicYear"
              defaultValue={exam?.academicYear ?? ""}
              placeholder="2026"
              maxLength={20}
            />
          </Field>

          <Field label={t("Description")} htmlFor="exam-description">
            <Textarea
              id="exam-description"
              name="description"
              defaultValue={exam?.description ?? ""}
              placeholder={t("Notes for staff")}
              maxLength={400}
              className="min-h-20"
            />
          </Field>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <div>
            <p className="text-sm font-medium">{t("Classes")}</p>
            <p className="text-xs text-muted-foreground">
              {t("Selected classes become the matrix columns.")}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {classes.map((item) => {
                const active = selectedClasses.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleClass(item.id)}
                    className={
                      active
                        ? "rounded-full bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground"
                        : "rounded-full bg-surface px-3 py-1.5 text-xs font-medium text-muted-foreground transition hover:bg-surface-alt"
                    }
                  >
                    {item.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-4">
              {(["CQ", "MCQ"] as const).map((type) => (
                <label
                  key={type}
                  className="flex cursor-pointer items-center gap-2 text-sm"
                >
                  <Checkbox
                    checked={paperTypes.includes(type)}
                    onCheckedChange={(checked) =>
                      togglePaperType(type, checked === true)
                    }
                  />
                  {t("{type} paper", { type: t(type) })}
                </label>
              ))}
              {hasPrimaryCell ? (
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={paperTypes.includes("MIXED")}
                    onCheckedChange={(checked) =>
                      togglePaperType("MIXED", checked === true)
                    }
                  />
                  {t("Primary (class 1–5)")}
                </label>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground tabular-nums">
              {t.plural(cellCount, {
                one: "{count} subject",
                other: "{count} subjects",
              })}{" "}
              ·{" "}
              {t.plural(slotCount, {
                one: "{count} slot",
                other: "{count} slots",
              })}
            </p>
          </div>

          {!selectedClasses.length ? (
            <div className="rounded-2xl border border-dashed border-border px-5 py-10 text-center text-sm text-muted-foreground">
              {t("Select at least one class to load its subjects.")}
            </div>
          ) : !visibleSubjects.length ? (
            <div className="rounded-2xl border border-dashed border-border px-5 py-10 text-center text-sm text-muted-foreground">
              {t(
                "These classes have no subjects mapped yet. Add them under Taxonomy first.",
              )}
            </div>
          ) : (
            <div className="max-h-88 overflow-auto rounded-2xl border border-border">
              <table className="w-full border-collapse text-sm">
                <thead className="sticky top-0 z-10 bg-surface">
                  <tr>
                    <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                      {t("Subject")}
                    </th>
                    {selectedClasses.map((classId) => (
                      <th key={classId} className="px-2 py-2 text-center">
                        <span className="block text-xs font-medium">
                          {classById.get(classId) ?? t("Class")}
                        </span>
                        <button
                          type="button"
                          onClick={() => selectColumn(classId)}
                          className="text-[11px] font-medium text-muted-foreground underline-offset-2 hover:underline"
                        >
                          {t("all")}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleSubjects.map((subject) => (
                    <tr key={subject.id} className="border-t border-border/60">
                      <td className="px-3 py-1.5 whitespace-nowrap">
                        {subject.name}
                      </td>
                      {selectedClasses.map((classId) => {
                        const key = `${classId}:${subject.id}`;
                        const valid = validPairs.has(key);
                        return (
                          <td key={classId} className="px-2 py-1.5 text-center">
                            {valid ? (
                              <span className="inline-flex justify-center">
                                <Checkbox
                                  checked={cells.has(key)}
                                  onCheckedChange={(checked) =>
                                    toggleCell(classId, subject.id, checked === true)
                                  }
                                  aria-label={t("{subject} for {class}", {
                                    subject: subject.name,
                                    class:
                                      classById.get(classId) ?? t("class"),
                                  })}
                                />
                              </span>
                            ) : (
                              <span className="text-muted-foreground/40">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <DialogFooter>
        <Button
          type="submit"
          variant="brand"
          disabled={pending || cellCount === 0 || paperTypes.length === 0}
        >
          {pending ? <Loader2 className="animate-spin" /> : null}
          {pending
            ? t("Saving…")
            : mode === "create"
              ? t("Create")
              : t("Save changes")}
        </Button>
      </DialogFooter>
    </form>
  );
}

