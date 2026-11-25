"use client";

import * as React from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n/client";
import {
  groupItemLabel,
  sectionMarks,
  type GroupItem,
  type GroupPayload,
  type SectionTypeOption,
} from "@/lib/group-kinds";
import { MAX_GROUP_ITEMS } from "@/lib/questions";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import {
  savePrimarySection,
  type PrimarySectionRow,
  type PrimarySectionScope,
} from "@/lib/primary-section-actions";

type Row = { key: number; prompt: string; answer: string };

function rowsFromItems(items: GroupItem[]): Row[] {
  const rows = items.map((item, index) => ({
    key: index,
    prompt: item.prompt,
    answer: item.answer ?? "",
  }));
  return rows.length ? rows : [{ key: 0, prompt: "", answer: "" }];
}

export function PrimarySectionDialog({
  open,
  onOpenChange,
  scope,
  sectionType,
  classId,
  classSubjectId,
  editing,
  readOnly = false,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scope: PrimarySectionScope;
  sectionType: SectionTypeOption;
  classId: string;
  classSubjectId: string;
  editing: PrimarySectionRow | null;
  readOnly?: boolean;
  onSaved: (section: PrimarySectionRow) => void;
}) {
  const t = useT();
  const payload = editing?.payload ?? null;
  const [rows, setRows] = React.useState<Row[]>(() =>
    rowsFromItems(payload?.items ?? []),
  );
  const [status, setStatus] = React.useState<"DRAFT" | "PUBLISHED">(
    editing?.status === "PUBLISHED" ? "PUBLISHED" : "DRAFT",
  );
  const [saving, setSaving] = React.useState(false);
  const nextKey = React.useRef(rows.length);

  const filled = rows.filter((row) => row.prompt.trim());
  const marksPerItem = sectionType.perItemMarks;
  const preview: GroupPayload = {
    groupKind: sectionType.key,
    items: filled.map((row) => ({
      prompt: row.prompt.trim(),
      ...(row.answer.trim() ? { answer: row.answer.trim() } : {}),
    })),
    perItemMarks: marksPerItem,
    choose: null,
    shape: sectionType.shape,
    label: sectionType.label,
    labelBn: sectionType.labelBn,
    defaultInstruction: sectionType.instruction,
    defaultInstructionBn: sectionType.instructionBn,
  };
  const count = filled.length;
  const marks = sectionMarks(preview);

  function update(key: number, field: "prompt" | "answer", value: string) {
    setRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, [field]: value } : row)),
    );
  }

  function addRow() {
    if (rows.length >= MAX_GROUP_ITEMS) {
      toast.error(t("This section already has the maximum number of items."));
      return;
    }
    setRows((prev) => [...prev, { key: nextKey.current++, prompt: "", answer: "" }]);
  }

  function removeRow(key: number) {
    setRows((prev) => (prev.length === 1 ? prev : prev.filter((row) => row.key !== key)));
  }

  async function save() {
    const items = filled.map((row) => ({
      prompt: row.prompt.trim(),
      ...(row.answer.trim() ? { answer: row.answer.trim() } : {}),
    }));
    if (items.length === 0) {
      toast.error(t("Add at least one item before saving."));
      return;
    }
    setSaving(true);
    try {
      const result = await savePrimarySection({
        scope,
        sectionId: editing?.id ?? null,
        classId,
        classSubjectId,
        sectionTypeId: sectionType.id,
        items,
        status: scope === "master" ? status : null,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(
        editing ? t("Section saved.") : t("Section added to the primary bank."),
      );
      onSaved(result.section);
      onOpenChange(false);
    } catch {
      toast.error(t("Could not reach the server. Your changes are still here."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <span className="font-bengali">{sectionType.labelBn}</span>
            <span className="text-sm font-normal text-muted-foreground">
              {sectionType.label}
            </span>
            {readOnly ? <Badge variant="muted">{t("View")}</Badge> : null}
          </DialogTitle>
          <DialogDescription className="font-bengali">
            {sectionType.instructionBn}
          </DialogDescription>
        </DialogHeader>

        {readOnly ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <Badge variant="muted">
                {t("{count} items", { count: payload?.items.length ?? 0 })}
              </Badge>
              <span className="rounded-full bg-surface px-2.5 py-0.5 text-xs tabular-nums">
                {toBengaliDigits(marksPerItem)}×{toBengaliDigits(count)}={toBengaliDigits(marks)}
              </span>
            </div>
            <ol className="flex flex-col gap-1.5 text-sm">
              {(payload?.items ?? []).map((item, index) => (
                <li key={index} className="flex gap-2">
                  <span className="shrink-0 text-muted-foreground">
                    ({groupItemLabel(index, true)})
                  </span>
                  <span className="min-w-0 flex-1 font-bengali">{item.prompt}</span>
                  {item.answer ? (
                    <span className="font-bengali text-xs text-muted-foreground">
                      {item.answer}
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <Label>{t("Items")}</Label>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {t("{count} items", { count: filled.length })}
                </span>
              </div>
              <div className="flex flex-col gap-2">
                {rows.map((row, index) => (
                  <div
                    key={row.key}
                    className="grid gap-2 rounded-2xl border border-border/60 p-2 sm:grid-cols-[1fr_1fr_auto]"
                  >
                    <Input
                      aria-label={t("Item {number}", { number: index + 1 })}
                      placeholder={t("Item {number}", { number: index + 1 })}
                      value={row.prompt}
                      maxLength={300}
                      onChange={(event) => update(row.key, "prompt", event.target.value)}
                      className="font-bengali"
                    />
                    <Input
                      aria-label={t("Answer (optional)")}
                      placeholder={t("Answer (optional)")}
                      value={row.answer}
                      maxLength={300}
                      onChange={(event) => update(row.key, "answer", event.target.value)}
                      className="font-bengali"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={t("Remove item")}
                      onClick={() => removeRow(row.key)}
                      disabled={rows.length === 1}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                ))}
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="self-start"
                onClick={addRow}
                disabled={rows.length >= MAX_GROUP_ITEMS}
              >
                <Plus />
                {t("Add more")}
              </Button>
            </div>

            {scope === "master" ? (
              <div className="flex flex-col gap-1.5">
                <Label>{t("When saved")}</Label>
                <div className="flex gap-2">
                  {(["DRAFT", "PUBLISHED"] as const).map((value) => (
                    <Button
                      key={value}
                      type="button"
                      size="sm"
                      variant={status === value ? "default" : "outline"}
                      onClick={() => setStatus(value)}
                    >
                      {value === "DRAFT" ? t("Draft") : t("Published")}
                    </Button>
                  ))}
                </div>
              </div>
            ) : null}

            <p className="text-xs text-muted-foreground">
              {t("{count} answers × {marks} each = {total} marks", {
                count,
                marks: marksPerItem,
                total: marks,
              })}
            </p>

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => onOpenChange(false)}
                disabled={saving}
              >
                {t("Cancel")}
              </Button>
              <Button type="button" onClick={save} disabled={saving}>
                {saving ? <Loader2 className="animate-spin" /> : null}
                {saving ? t("Saving…") : t("Save section")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
