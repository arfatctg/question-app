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
import { useT } from "@/i18n/client";
import { emptyActionState } from "@/lib/form-state";
import { saveTeachingAssignments } from "@/lib/institution-actions";

export type AssignOption = { id: string; name: string };

export function AssignMemberDialog({
  trigger,
  membershipId,
  memberName,
  classes,
  subjects,
  pairs,
  initial,
}: {
  trigger: React.ReactNode;
  membershipId: string;
  memberName: string;
  classes: AssignOption[];
  subjects: AssignOption[];
  pairs: { classId: string; subjectId: string }[];
  initial: { classId: string; subjectId: string }[];
}) {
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
      <DialogContent className="max-w-4xl grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] overflow-hidden">
        <DialogHeader>
          <DialogTitle>{memberName}</DialogTitle>
          <DialogDescription>
            {t(
              "Tick the classes and subjects this person teaches. They can then see and build every paper of those subjects in every exam, without changing anything for other teachers.",
            )}
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <AssignForm
            key={instance}
            membershipId={membershipId}
            classes={classes}
            subjects={subjects}
            pairs={pairs}
            initial={initial}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function AssignForm({
  membershipId,
  classes,
  subjects,
  pairs,
  initial,
  onClose,
}: {
  membershipId: string;
  classes: AssignOption[];
  subjects: AssignOption[];
  pairs: { classId: string; subjectId: string }[];
  initial: { classId: string; subjectId: string }[];
  onClose: () => void;
}) {
  const t = useT();
  const [state, formAction, pending] = React.useActionState(
    saveTeachingAssignments,
    emptyActionState,
  );

  const validPairs = React.useMemo(
    () => new Set(pairs.map((pair) => `${pair.classId}:${pair.subjectId}`)),
    [pairs],
  );

  const [cells, setCells] = React.useState<Set<string>>(
    () => new Set(initial.map((cell) => `${cell.classId}:${cell.subjectId}`)),
  );

  React.useEffect(() => {
    if (state.success) {
      toast.success(state.success);
      onClose();
    }
    if (state.error) toast.error(state.error);
  }, [state, onClose]);

  const visibleSubjects = React.useMemo(
    () =>
      subjects.filter((subject) =>
        classes.some((item) => validPairs.has(`${item.id}:${subject.id}`)),
      ),
    [subjects, classes, validPairs],
  );

  function toggleCell(classId: string, subjectId: string, checked: boolean) {
    setCells((current) => {
      const next = new Set(current);
      const key = `${classId}:${subjectId}`;
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  function toggleRow(classId: string) {
    const valid = visibleSubjects.filter((subject) =>
      validPairs.has(`${classId}:${subject.id}`),
    );
    const allSelected = valid.every((subject) =>
      cells.has(`${classId}:${subject.id}`),
    );
    setCells((current) => {
      const next = new Set(current);
      for (const subject of valid) {
        const key = `${classId}:${subject.id}`;
        if (allSelected) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  }

  function columnCells(subjectId: string) {
    return classes
      .filter((item) => validPairs.has(`${item.id}:${subjectId}`))
      .map((item) => `${item.id}:${subjectId}`);
  }

  function columnState(subjectId: string): boolean | "indeterminate" {
    const keys = columnCells(subjectId);
    const selected = keys.filter((key) => cells.has(key)).length;
    if (selected === 0) return false;
    return selected === keys.length ? true : "indeterminate";
  }

  function toggleColumn(subjectId: string) {
    const keys = columnCells(subjectId);
    const allSelected = keys.every((key) => cells.has(key));
    setCells((current) => {
      const next = new Set(current);
      for (const key of keys) {
        if (allSelected) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  }

  const selected = [...cells].map((key) => {
    const [classId, subjectId] = key.split(":");
    return { classId, subjectId };
  });

  return (
    <form action={formAction} className="flex min-h-0 flex-col gap-4">
      <input type="hidden" name="membershipId" value={membershipId} />
      <input type="hidden" name="cells" value={JSON.stringify(selected)} />

      {state.error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          {state.error}
        </p>
      ) : null}

      {classes.length === 0 || visibleSubjects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-5 py-10 text-center text-sm text-muted-foreground">
          {t("No class has subjects mapped yet. Add them under Taxonomy first.")}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto rounded-2xl border border-border">
          <table className="w-full border-collapse text-sm">
            <thead className="sticky top-0 z-20 bg-surface">
              <tr>
                <th className="sticky left-0 z-30 border-r border-border/60 bg-surface px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                  {t("Class")}
                </th>
                {visibleSubjects.map((subject) => (
                  <th key={subject.id} className="px-2 py-2 text-center">
                    <span className="block text-xs font-medium">
                      {subject.name}
                    </span>
                    <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-normal text-muted-foreground">
                      <Checkbox
                        className="size-4"
                        checked={columnState(subject.id) === true}
                        indeterminate={
                          columnState(subject.id) === "indeterminate"
                        }
                        onCheckedChange={() => toggleColumn(subject.id)}
                        aria-label={t("Select {subject} for every class", {
                          subject: subject.name,
                        })}
                      />
                      <button
                        type="button"
                        onClick={() => toggleColumn(subject.id)}
                        className="underline-offset-2 hover:underline"
                      >
                        {t("All")}
                      </button>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {classes.map((item) => (
                <tr key={item.id} className="border-t border-border/60">
                  <td className="sticky left-0 z-10 border-r border-border/60 bg-popover px-3 py-1.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleRow(item.id)}
                      className="font-medium underline-offset-2 hover:underline"
                      aria-label={t("Toggle every subject of {class}", {
                        class: item.name,
                      })}
                    >
                      {item.name}
                    </button>
                  </td>
                  {visibleSubjects.map((subject) => {
                    const key = `${item.id}:${subject.id}`;
                    const valid = validPairs.has(key);
                    return (
                      <td key={subject.id} className="px-2 py-1.5 text-center">
                        {valid ? (
                          <span className="inline-flex justify-center">
                            <Checkbox
                              checked={cells.has(key)}
                              onCheckedChange={(checked) =>
                                toggleCell(item.id, subject.id, checked === true)
                              }
                              aria-label={t("{subject} for {class}", {
                                subject: subject.name,
                                class: item.name,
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

      <DialogFooter className="items-center gap-2 sm:justify-between">
        <p className="text-xs text-muted-foreground tabular-nums">
          {t.plural(selected.length, {
            one: "{count} class and subject combination selected",
            other: "{count} class and subject combinations selected",
          })}
        </p>
        <Button
          type="submit"
          variant="brand"
          disabled={pending || classes.length === 0}
        >
          {pending ? <Loader2 className="animate-spin" /> : null}
          {pending ? t("Saving…") : t("Save assignments")}
        </Button>
      </DialogFooter>
    </form>
  );
}
