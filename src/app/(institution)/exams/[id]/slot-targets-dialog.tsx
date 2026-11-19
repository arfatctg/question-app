"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";
import { emptyActionState } from "@/lib/form-state";
import { updateSlotTargets } from "../exam-actions";

type SlotTargetsDialogProps = {
  slotId: string;
  label: string;
  targetCount: number;
  targetMarks: number;
  trigger: React.ReactNode;
};

export function SlotTargetsDialog({
  slotId,
  label,
  targetCount,
  targetMarks,
  trigger,
}: SlotTargetsDialogProps) {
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
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Blueprint targets")}</DialogTitle>
          <DialogDescription>
            {t("Set how many questions and marks {label} should contain.", {
              label,
            })}
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <TargetsForm
            key={instance}
            slotId={slotId}
            targetCount={targetCount}
            targetMarks={targetMarks}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function TargetsForm({
  slotId,
  targetCount,
  targetMarks,
  onClose,
}: {
  slotId: string;
  targetCount: number;
  targetMarks: number;
  onClose: () => void;
}) {
  const t = useT();
  const [state, formAction, pending] = React.useActionState(
    updateSlotTargets,
    emptyActionState,
  );

  React.useEffect(() => {
    if (state.success) {
      toast.success(state.success);
      onClose();
    }
    if (state.error) toast.error(state.error);
  }, [state, onClose]);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="slotId" value={slotId} />
      <FormGrid>
        <Field label={t("Question target")} htmlFor="slot-target-count">
          <Input
            id="slot-target-count"
            name="targetCount"
            type="number"
            min={1}
            max={200}
            defaultValue={targetCount}
            required
          />
        </Field>
        <Field label={t("Total marks")} htmlFor="slot-target-marks">
          <Input
            id="slot-target-marks"
            name="targetMarks"
            type="number"
            min={1}
            max={1000}
            step="0.5"
            defaultValue={targetMarks}
            required
          />
        </Field>
      </FormGrid>
      {state.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
      <DialogFooter>
        <Button type="submit" variant="brand" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null}
          {pending ? t("Saving…") : t("Save targets")}
        </Button>
      </DialogFooter>
    </form>
  );
}
