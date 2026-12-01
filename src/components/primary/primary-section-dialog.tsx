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
  isGroupShape,
  sectionMarks,
  type GroupItem,
  type GroupPayload,
  type SectionTypeOption,
} from "@/lib/group-kinds";
import { MAX_SECTION_ITEMS } from "@/lib/questions";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import {
  savePrimarySection,
  type PrimarySectionRow,
  type PrimarySectionScope,
} from "@/lib/primary-section-actions";

type Row = {
  key: number;
  prompt: string;
  answer: string;
  options: string[];
  /** Null until an option is marked; the answer is optional. */
  correctIndex: number | null;
  chapterId: string;
};

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;

function blankRow(key: number, multipleChoice: boolean, chapterId = ""): Row {
  return {
    key,
    prompt: "",
    answer: "",
    options: multipleChoice ? ["", "", "", ""] : [],
    correctIndex: null,
    chapterId,
  };
}

function rowsFromItems(items: GroupItem[], multipleChoice: boolean): Row[] {
  const rows = items.map((item, index) => ({
    key: index,
    prompt: item.prompt,
    answer: item.answer ?? "",
    options: item.options ? [...item.options] : [],
    correctIndex: item.correctIndex ?? null,
    chapterId: item.chapterId ?? "",
  }));
  return rows.length ? rows : [blankRow(0, multipleChoice)];
}

export function PrimarySectionDialog({
  open,
  onOpenChange,
  scope,
  sectionType,
  chapters,
  classId,
  classSubjectId,
  editing,
  readOnly = false,
  append = false,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scope: PrimarySectionScope;
  sectionType: SectionTypeOption;
  chapters: { id: string; title: string; titleBn: string | null }[];
  classId: string;
  classSubjectId: string;
  editing: PrimarySectionRow | null;
  readOnly?: boolean;
  /** Opens with an empty list; saving adds the rows to the saved section. */
  append?: boolean;
  onSaved: (section: PrimarySectionRow) => void;
}) {
  const t = useT();
  const payload = editing?.payload ?? null;
  const isMcq = sectionType.shape === "mcq";
  const [rows, setRows] = React.useState<Row[]>(() =>
    rowsFromItems(payload?.items ?? [], isMcq),
  );
  const [status, setStatus] = React.useState<"DRAFT" | "PUBLISHED">(
    editing?.status === "PUBLISHED" ? "PUBLISHED" : "DRAFT",
  );
  const [saving, setSaving] = React.useState(false);
  const nextKey = React.useRef(rows.length);

  const chapterTitle = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const chapter of chapters) {
      map.set(chapter.id, chapter.titleBn || chapter.title);
    }
    return map;
  }, [chapters]);

  function chapterField(row: Row) {
    if (chapters.length === 0) return null;
    return (
      <select
        aria-label={t("Chapter")}
        value={row.chapterId}
        onChange={(event) => updateChapter(row.key, event.target.value)}
        className="w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-xs"
      >
        <option value="">{t("No chapter")}</option>
        {chapters.map((chapter) => (
          <option key={chapter.id} value={chapter.id}>
            {chapter.titleBn || chapter.title}
          </option>
        ))}
      </select>
    );
  }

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
    shape: isGroupShape(sectionType.shape) ? sectionType.shape : "topic",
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

  function updateChapter(key: number, chapterId: string) {
    setRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, chapterId } : row)),
    );
  }

  function updateOption(key: number, index: number, value: string) {
    setRows((prev) =>
      prev.map((row) =>
        row.key === key
          ? {
              ...row,
              options: row.options.map((option, position) =>
                position === index ? value : option,
              ),
            }
          : row,
      ),
    );
  }

  function setCorrect(key: number, index: number | null) {
    setRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, correctIndex: index } : row)),
    );
  }

  function addOption(key: number) {
    setRows((prev) =>
      prev.map((row) =>
        row.key === key && row.options.length < MAX_OPTIONS
          ? { ...row, options: [...row.options, ""] }
          : row,
      ),
    );
  }

  function removeOption(key: number, index: number) {
    setRows((prev) =>
      prev.map((row) => {
        if (row.key !== key || row.options.length <= MIN_OPTIONS) return row;
        const options = row.options.filter((_option, position) => position !== index);
        const correctIndex =
          row.correctIndex === null
            ? null
            : index < row.correctIndex
              ? row.correctIndex - 1
              : index === row.correctIndex
                ? null
                : row.correctIndex;
        return {
          ...row,
          options,
          correctIndex:
            correctIndex === null
              ? null
              : Math.min(correctIndex, options.length - 1),
        };
      }),
    );
  }

  function addRow() {
    if (rows.length >= MAX_SECTION_ITEMS) {
      toast.error(t("This section already has the maximum number of items."));
      return;
    }
    setRows((prev) => [
      ...prev,
      blankRow(nextKey.current++, isMcq, prev[prev.length - 1]?.chapterId ?? ""),
    ]);
  }

  function removeRow(key: number) {
    setRows((prev) => (prev.length === 1 ? prev : prev.filter((row) => row.key !== key)));
  }

  async function save() {
    const originals = payload?.items ?? [];
    if (
      isMcq &&
      filled.some((row) => {
        const options = row.options.filter((option) => option.trim());
        return options.length > 0 && options.length < MIN_OPTIONS;
      })
    ) {
      toast.error(t("Each multiple-choice item needs at least two options."));
      return;
    }
    const items = filled.map((row) => {
      const original = originals.find((item) => item.prompt === row.prompt.trim());
      if (isMcq) {
        const options = row.options.map((option) => option.trim()).filter(Boolean);
        if (options.length === 0) {
          // Items saved before options were editable keep their plain answer.
          return {
            ...(original?.meta ? { meta: original.meta } : {}),
            prompt: row.prompt.trim(),
            ...(row.answer.trim() ? { answer: row.answer.trim() } : {}),
            ...(row.chapterId ? { chapterId: row.chapterId } : {}),
          };
        }
        const marked =
          row.correctIndex === null
            ? null
            : (row.options[row.correctIndex] ?? "").trim();
        const found = marked ? options.indexOf(marked) : -1;
        return {
          ...(original?.meta ? { meta: original.meta } : {}),
          prompt: row.prompt.trim(),
          options,
          ...(found >= 0
            ? { correctIndex: found, answer: options[found] }
            : {}),
          ...(row.chapterId ? { chapterId: row.chapterId } : {}),
        };
      }
      return {
        ...(original?.options ? { options: original.options } : {}),
        ...(typeof original?.correctIndex === "number"
          ? { correctIndex: original.correctIndex }
          : {}),
        ...(original?.meta ? { meta: original.meta } : {}),
        prompt: row.prompt.trim(),
        ...(row.answer.trim() ? { answer: row.answer.trim() } : {}),
        ...(row.chapterId ? { chapterId: row.chapterId } : {}),
      };
    });
    if (items.length === 0) {
      toast.error(t("Add at least one item before saving."));
      return;
    }
    if (items.length > MAX_SECTION_ITEMS) {
      toast.error(
        t("A section can hold at most {limit} items.", { limit: MAX_SECTION_ITEMS }),
      );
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
        append,
        status: scope === "master" && !append ? status : null,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(
        append
          ? t("Items added to the section.")
          : editing
            ? t("Section saved.")
            : t("Section added to the primary bank."),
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
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="font-bengali">{item.prompt}</span>
                    {item.chapterId && chapterTitle.get(item.chapterId) ? (
                      <span className="text-xs text-muted-foreground">
                        {chapterTitle.get(item.chapterId)}
                      </span>
                    ) : null}
                    {item.options?.length ? (
                      <span className="font-bengali text-xs text-muted-foreground">
                        {item.options
                          .map(
                            (option, optionIndex) =>
                              `${groupItemLabel(optionIndex, true)}. ${option}${
                                optionIndex === item.correctIndex ? " ✓" : ""
                              }`,
                          )
                          .join("  ·  ")}
                      </span>
                    ) : null}
                  </div>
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
            {append ? (
              <p className="rounded-xl bg-surface px-3 py-2 text-xs text-muted-foreground">
                {t("New items are added to the saved section. Edit the full list from Saved sections.")}
              </p>
            ) : null}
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
                    className={
                      isMcq
                        ? "flex flex-col gap-2 rounded-2xl border border-border/60 p-2"
                        : chapters.length > 0
                          ? "grid gap-2 rounded-2xl border border-border/60 p-2 sm:grid-cols-[1fr_1fr_minmax(7rem,9rem)_auto]"
                          : "grid gap-2 rounded-2xl border border-border/60 p-2 sm:grid-cols-[1fr_1fr_auto]"
                    }
                  >
                    <div
                      className={
                        isMcq
                          ? chapters.length > 0
                            ? "grid gap-2 sm:grid-cols-[1fr_minmax(7rem,9rem)_auto]"
                            : "grid gap-2 sm:grid-cols-[1fr_auto]"
                          : "contents"
                      }
                    >
                      <Input
                        aria-label={t("Item {number}", { number: index + 1 })}
                        placeholder={t("Item {number}", { number: index + 1 })}
                        value={row.prompt}
                        maxLength={300}
                        onChange={(event) => update(row.key, "prompt", event.target.value)}
                        className="font-bengali"
                      />
                      {isMcq ? null : (
                        <Input
                          aria-label={t("Answer (optional)")}
                          placeholder={t("Answer (optional)")}
                          value={row.answer}
                          maxLength={300}
                          onChange={(event) => update(row.key, "answer", event.target.value)}
                          className="font-bengali"
                        />
                      )}
                      {chapterField(row)}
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
                    {isMcq ? (
                      <div className="flex flex-col gap-1.5 pl-1">
                        {row.options.length === 0 ? (
                          <Input
                            aria-label={t("Answer (optional)")}
                            placeholder={t("Answer (optional)")}
                            value={row.answer}
                            maxLength={300}
                            onChange={(event) => update(row.key, "answer", event.target.value)}
                            className="font-bengali"
                          />
                        ) : null}
                        {row.options.map((option, optionIndex) => (
                          <div key={optionIndex} className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`correct-${row.key}`}
                              className="size-4 shrink-0 accent-foreground"
                              checked={row.correctIndex === optionIndex}
                              onChange={() => setCorrect(row.key, optionIndex)}
                              aria-label={t("Correct option")}
                            />
                            <Input
                              aria-label={t("Option {letter}", {
                                letter: groupItemLabel(optionIndex, true),
                              })}
                              placeholder={t("Option {letter}", {
                                letter: groupItemLabel(optionIndex, true),
                              })}
                              value={option}
                              maxLength={300}
                              onChange={(event) =>
                                updateOption(row.key, optionIndex, event.target.value)
                              }
                              className="font-bengali"
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={t("Remove option")}
                              onClick={() => removeOption(row.key, optionIndex)}
                              disabled={row.options.length <= MIN_OPTIONS}
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </div>
                        ))}
                        <label className="flex items-center gap-2 text-xs text-muted-foreground">
                          <input
                            type="radio"
                            name={`correct-${row.key}`}
                            className="size-4 shrink-0 accent-foreground"
                            checked={row.correctIndex === null}
                            onChange={() => setCorrect(row.key, null)}
                          />
                          {t("No answer marked (optional)")}
                        </label>
                        {row.options.length < MAX_OPTIONS ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="self-start"
                            onClick={() => addOption(row.key)}
                          >
                            <Plus />
                            {t("Add option")}
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="self-start"
                onClick={addRow}
                disabled={rows.length >= MAX_SECTION_ITEMS}
              >
                <Plus />
                {t("Add more")}
              </Button>
            </div>

            {scope === "master" && !append ? (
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
