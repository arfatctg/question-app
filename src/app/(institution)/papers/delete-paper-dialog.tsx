"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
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
import { useT } from "@/i18n/client";
import { deletePaper } from "@/lib/paper-actions";

export function DeletePaperDialog({
  paperId,
  paperTitle,
  redirectTo,
  trigger,
}: {
  paperId: string;
  paperTitle: string;
  redirectTo?: string;
  trigger?: React.ReactNode;
}) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function remove() {
    setPending(true);
    setError(null);
    try {
      const result = await deletePaper(paperId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success(t("Paper deleted."));
      setOpen(false);
      if (redirectTo) {
        router.push(redirectTo);
      } else {
        router.refresh();
      }
    } catch {
      setError(t("Could not delete the paper. Try again."));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (next) setError(null);
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`${t("Delete")} ${paperTitle}`}
            title={t("Delete paper")}
          >
            <Trash2 className="text-destructive" />
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Delete paper")}</DialogTitle>
          <DialogDescription>
            {t(
              "{paperTitle} will be removed from this institution. Questions stay in your library and the exam slot goes back to not started.",
              { paperTitle },
            )}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p className="text-xs text-danger" role="alert">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={pending}
          >
            {t("Cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => void remove()}
            disabled={pending}
          >
            {pending ? <Loader2 className="animate-spin" /> : null}
            {pending ? t("Deleting…") : t("Delete paper")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
