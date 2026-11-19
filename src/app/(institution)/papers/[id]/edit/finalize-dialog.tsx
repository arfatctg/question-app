"use client";

import * as React from "react";
import { AlertTriangle, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/client";

type FinalizeOutcome =
  | { ok: true; version: number }
  | { ok: false; error: string };

export function FinalizeDialog({
  open,
  onOpenChange,
  itemCount,
  totalMarks,
  duplicates,
  onConfirm,
  onFinalized,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemCount: number;
  totalMarks: number;
  duplicates: number;
  onConfirm: (reason: string) => Promise<FinalizeOutcome>;
  onFinalized: (version: number) => void;
}) {
  const t = useT();
  const [reason, setReason] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setReason("");
      setError(null);
      setPending(false);
    }
  }, [open]);

  async function handleConfirm() {
    setPending(true);
    setError(null);
    try {
      const result = await onConfirm(reason);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onOpenChange(false);
      onFinalized(result.version);
    } catch {
      setError(t("Could not finalise the paper. Try again."));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("Finalise this paper?")}</DialogTitle>
          <DialogDescription>
            {t(
              "A finalised paper becomes read-only and is saved as a version so it can always be reprinted exactly.",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl bg-surface-alt px-3 py-2 text-sm">
            <span>
              <span className="font-semibold tabular-nums">{itemCount}</span>{" "}
              {t("questions")}
            </span>
            <span>
              <span className="font-semibold tabular-nums">{totalMarks}</span>{" "}
              {t("marks")}
            </span>
          </div>

          {duplicates > 0 ? (
            <div className="flex items-start gap-2 rounded-2xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <p>
                {t.plural(duplicates, {
                  one: "{count} repeated question was found. You can still finalise, but check the paper first.",
                  other:
                    "{count} repeated questions were found. You can still finalise, but check the paper first.",
                })}
              </p>
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="finalize-reason" className="text-xs font-medium">
              {t("Note (optional)")}
            </label>
            <Textarea
              id="finalize-reason"
              value={reason}
              maxLength={300}
              rows={2}
              placeholder={t("e.g. Mid-term exam, first sitting")}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>

          {error ? (
            <p className="text-xs text-danger" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            {t("Cancel")}
          </Button>
          <Button
            variant="brand"
            onClick={() => void handleConfirm()}
            disabled={pending || itemCount === 0}
          >
            {pending ? <Loader2 className="animate-spin" /> : <Check />}
            {t("Finalise paper")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
