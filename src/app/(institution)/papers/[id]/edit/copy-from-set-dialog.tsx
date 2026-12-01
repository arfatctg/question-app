"use client";

import * as React from "react";
import { AlertTriangle, Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLocale, useT } from "@/i18n/client";
import { formatDateTime } from "@/i18n/format";
import { copyPaperContent } from "@/lib/paper-actions";
import type { PaperBuilderItem, PaperSectionTitle } from "@/lib/paper-types";
import { cn } from "@/lib/utils";

export type CopySource = {
  id: string;
  label: string;
  itemCount: number;
  totalMarks: number;
  finalizedAt: string | null;
  authorName: string | null;
};

export function CopyFromSetDialog({
  open,
  onOpenChange,
  paperId,
  sources,
  currentCount,
  onCopied,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  paperId: string;
  sources: CopySource[];
  currentCount: number;
  onCopied: (
    items: PaperBuilderItem[],
    sections: PaperSectionTitle[],
  ) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const [selected, setSelected] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) {
      setSelected(null);
      setError(null);
      setBusy(false);
    }
  }, [open]);

  async function handleCopy() {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const result = await copyPaperContent({
        targetPaperId: paperId,
        sourcePaperId: selected,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onCopied(result.items, result.sections);
      toast.success(
        t.plural(result.items.length, {
          one: "Copied {count} question into this set.",
          other: "Copied {count} questions into this set.",
        }),
      );
    } catch {
      setError(t("Could not copy the questions. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("Copy from a finalised set")}</DialogTitle>
          <DialogDescription>
            {t(
              "Copies the questions of another finalised set of this class and subject. You can still add, edit, remove and reorder them afterwards.",
            )}
          </DialogDescription>
        </DialogHeader>

        {sources.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {t(
              "No other finalised set exists for this class and subject yet.",
            )}
          </p>
        ) : (
          <ul className="flex max-h-72 flex-col gap-2 overflow-y-auto">
            {sources.map((source) => (
              <li key={source.id}>
                <button
                  type="button"
                  onClick={() => setSelected(source.id)}
                  className={cn(
                    "flex w-full flex-col gap-1 rounded-2xl border px-3 py-2.5 text-left transition",
                    selected === source.id
                      ? "border-brand bg-brand/5"
                      : "border-border/60 hover:border-border",
                  )}
                >
                  <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {source.label}
                    <Badge variant="muted">
                      {t.plural(source.itemCount, {
                        one: "{count} question",
                        other: "{count} questions",
                      })}
                    </Badge>
                    <span className="text-xs font-normal text-muted-foreground tabular-nums">
                      {source.totalMarks} {t("marks")}
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {source.authorName ? `${source.authorName} · ` : ""}
                    {source.finalizedAt
                      ? formatDateTime(locale, source.finalizedAt)
                      : t("Finalised")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {currentCount > 0 ? (
          <p className="flex items-start gap-2 rounded-2xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            {t.plural(currentCount, {
              one: "Copying replaces the {count} question currently in this set.",
              other:
                "Copying replaces the {count} questions currently in this set.",
            })}
          </p>
        ) : null}

        {error ? (
          <p className="text-xs text-danger" role="alert">
            {error}
          </p>
        ) : null}

        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            {t("Cancel")}
          </Button>
          <Button
            variant="brand"
            onClick={() => void handleCopy()}
            disabled={!selected || busy}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Copy />}
            {t("Copy questions")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
