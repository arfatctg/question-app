"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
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
import { deleteExam } from "./exam-actions";

type DeleteExamDialogProps = {
  examId: string;
  examName: string;
  trigger: React.ReactNode;
  redirectTo?: string;
};

export function DeleteExamDialog({
  examId,
  examName,
  trigger,
  redirectTo,
}: DeleteExamDialogProps) {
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
          <DialogTitle>{t("Delete exam")}</DialogTitle>
          <DialogDescription>
            {t("{exam} will be removed from this institution.", {
              exam: examName,
            })}
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <DeleteForm
            key={instance}
            examId={examId}
            redirectTo={redirectTo}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function DeleteForm({
  examId,
  redirectTo,
  onClose,
}: {
  examId: string;
  redirectTo?: string;
  onClose: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const [deletePapers, setDeletePapers] = React.useState(true);
  const [state, formAction, pending] = React.useActionState(
    deleteExam,
    emptyActionState,
  );

  React.useEffect(() => {
    if (state.success) {
      toast.success(state.success);
      onClose();
      if (redirectTo) router.push(redirectTo);
    }
    if (state.error) toast.error(state.error);
  }, [state, onClose, redirectTo, router]);

  return (
    <form action={formAction}>
      <input type="hidden" name="examId" value={examId} />
      <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-surface px-4 py-3 text-sm">
        <Checkbox
          checked={deletePapers}
          onCheckedChange={(checked) => setDeletePapers(checked === true)}
        />
        <span>{t("Also delete the papers built under this exam")}</span>
      </label>
      {deletePapers ? (
        <input type="hidden" name="deletePapers" value="on" />
      ) : null}
      <DialogFooter>
        <Button
          type="submit"
          variant="destructive"
          disabled={pending}
        >
          {pending ? <Loader2 className="animate-spin" /> : null}
          {pending ? t("Deleting…") : t("Delete exam")}
        </Button>
      </DialogFooter>
    </form>
  );
}
