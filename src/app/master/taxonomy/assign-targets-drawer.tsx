"use client";

import * as React from "react";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useT } from "@/i18n/client";
import { emptyActionState, type ActionState } from "@/lib/form-state";
import type { SectionTypeOption } from "@/lib/group-kinds";
import { assignSectionTargets } from "@/lib/section-type-actions";
import {
  ClassSubjectPicker,
  targetKey,
  type TaxonomyClassroom,
} from "./class-subject-picker";

export function AssignTargetsDrawer({
  classrooms,
  row,
  trigger,
}: {
  classrooms: TaxonomyClassroom[];
  row: SectionTypeOption;
  trigger: React.ReactNode;
}) {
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
      <DialogContent
        showCloseButton={false}
        className="top-0 right-0 left-auto flex h-dvh max-h-none w-full max-w-2xl translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-y-0 border-r-0 p-0 duration-300 data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right"
      >
        {open ? (
          <DrawerBody
            key={instance}
            classrooms={classrooms}
            row={row}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function DrawerBody({
  classrooms,
  row,
  onClose,
}: {
  classrooms: TaxonomyClassroom[];
  row: SectionTypeOption;
  onClose: () => void;
}) {
  const t = useT();
  const [state, formAction, pending] = React.useActionState<
    ActionState,
    FormData
  >(assignSectionTargets, emptyActionState);
  const [selected, setSelected] = React.useState<Set<string>>(
    () =>
      new Set(
        row.targets.map((target) => targetKey(target.classId, target.subjectId)),
      ),
  );

  React.useEffect(() => {
    if (state.success) {
      toast.success(state.success);
      onClose();
    }
  }, [state, onClose]);

  const classCount = classrooms.filter((classroom) =>
    classroom.subjects.some((subject) =>
      selected.has(targetKey(classroom.id, subject.id)),
    ),
  ).length;

  return (
    <form action={formAction} className="flex h-full min-h-0 flex-col">
      <input type="hidden" name="sectionTypeId" value={row.id} />

      <div className="flex items-start justify-between gap-4 border-b border-border/60 px-6 py-5">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            {t("Assign availability")}
          </p>
          <DialogTitle className="mt-1 truncate text-lg">{row.label}</DialogTitle>
          <DialogDescription className="mt-0.5 truncate text-xs">
            <span className="font-bengali">{row.labelBn}</span>
            {" · "}
            <span className="font-mono">{row.key}</span>
          </DialogDescription>
        </div>
        <DialogClose asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="shrink-0 text-muted-foreground"
          >
            <X />
            <span className="sr-only">{t("Close")}</span>
          </Button>
        </DialogClose>
      </div>

      {state.error ? (
        <p
          role="alert"
          className="border-b border-border/60 bg-destructive/10 px-6 py-2.5 text-sm text-destructive"
        >
          {state.error}
        </p>
      ) : null}

      <div className="min-h-0 flex-1">
        <ClassSubjectPicker
          classrooms={classrooms}
          selected={selected}
          onChange={setSelected}
          className="h-full rounded-none border-0"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-surface/60 px-6 py-4">
        <p className="text-xs font-medium text-muted-foreground">
          {selected.size === 0
            ? t("Nothing selected yet.")
            : t(
                "Selected across {classes} classes ({subjects} subjects total)",
                { classes: classCount, subjects: selected.size },
              )}
        </p>
        <div className="flex items-center gap-2">
          <DialogClose asChild>
            <Button type="button" variant="ghost" size="sm">
              {t("Cancel")}
            </Button>
          </DialogClose>
          <Button
            type="submit"
            size="sm"
            disabled={pending || selected.size === 0}
          >
            {pending ? <Loader2 className="animate-spin" /> : null}
            {pending ? t("Saving…") : t("Save assignments")}
          </Button>
        </div>
      </div>
    </form>
  );
}
