"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, ImagePlus, Loader2, Plus, Search, Trash2, X } from "lucide-react";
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
import { MathText } from "@/components/ui/math-text";
import {
  parseInlineToVerticalMath,
  VerticalMath,
  VerticalMathInputs,
} from "@/components/questions/vertical-math";
import {
  WritingGridInputs,
  WritingGridView,
} from "@/components/questions/writing-grid";
import { useT } from "@/i18n/client";
import {
  formatVerticalMathPrompt,
  groupItemLabel,
  isGroupShape,
  sectionMarks,
  type GroupItem,
  type GroupPayload,
  type SectionTypeOption,
  type VerticalMath as VerticalMathData,
  type WritingGrid,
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
  imageUrls: string[];
  verticalMath: VerticalMathData | null;
  writingGrid: WritingGrid | null;
  options: string[];
  /** Null until an option is marked; the answer is optional. */
  correctIndex: number | null;
  chapterId: string;
};

const QUICK_SHAPES: {
  label: "Square" | "Rectangle" | "Triangle" | "Circle";
  svg: string;
}[] = [
  {
    label: "Square",
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 72 72"><rect x="6" y="6" width="60" height="60" fill="none" stroke="#111827" stroke-width="2.5"/></svg>',
  },
  {
    label: "Rectangle",
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="104" height="68" viewBox="0 0 104 68"><rect x="6" y="6" width="92" height="56" fill="none" stroke="#111827" stroke-width="2.5"/></svg>',
  },
  {
    label: "Triangle",
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="88" height="72" viewBox="0 0 88 72"><polygon points="44,6 82,66 6,66" fill="none" stroke="#111827" stroke-width="2.5"/></svg>',
  },
  {
    label: "Circle",
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 72 72"><circle cx="36" cy="36" r="30" fill="none" stroke="#111827" stroke-width="2.5"/></svg>',
  },
];

function svgDataUrl(svg: string) {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;
const DIALOG_PAGE_SIZE = 15;

function blankRow(key: number, multipleChoice: boolean, chapterId = ""): Row {
  return {
    key,
    prompt: "",
    answer: "",
    imageUrls: [],
    verticalMath: null,
    writingGrid: null,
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
    imageUrls: item.imageUrls?.length
      ? [...item.imageUrls]
      : item.imageUrl
        ? [item.imageUrl]
        : [],
    verticalMath: item.verticalMath
      ? {
          numbers: [...item.verticalMath.numbers],
          operator: item.verticalMath.operator,
        }
      : null,
    writingGrid: item.writingGrid
      ? {
          ...item.writingGrid,
          cells: [...item.writingGrid.cells],
        }
      : null,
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
  const [searchQuery, setSearchQuery] = React.useState("");
  const [chapterFilter, setChapterFilter] = React.useState("");
  const [page, setPage] = React.useState(1);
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

  const filled = rows.filter(
    (row) =>
      row.prompt.trim() ||
      row.imageUrls.length > 0 ||
      Boolean(row.writingGrid && row.writingGrid.cells.length > 0) ||
      (row.verticalMath &&
        row.verticalMath.numbers.filter((n) => n.trim()).length >= 2),
  );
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

  function updateVerticalMath(key: number, next: VerticalMathData | null) {
    setRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, verticalMath: next } : row)),
    );
  }

  function updateWritingGrid(key: number, next: WritingGrid | null) {
    setRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, writingGrid: next } : row)),
    );
  }

  function addImage(key: number, url: string) {
    setRows((prev) =>
      prev.map((row) =>
        row.key === key && row.imageUrls.length < 10
          ? { ...row, imageUrls: [...row.imageUrls, url] }
          : row,
      ),
    );
  }

  function removeImage(key: number, idx: number) {
    setRows((prev) =>
      prev.map((row) =>
        row.key === key
          ? { ...row, imageUrls: row.imageUrls.filter((_, i) => i !== idx) }
          : row,
      ),
    );
  }

  function handleImageFile(key: number, file: File | undefined) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.error(t("Image must be under 2 MB."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        addImage(key, reader.result);
      }
    };
    reader.readAsDataURL(file);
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

  const filteredRows = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => {
        if (chapterFilter && row.chapterId !== chapterFilter) return false;
        if (!q) return true;
        return (
          row.prompt.toLowerCase().includes(q) ||
          row.answer.toLowerCase().includes(q) ||
          row.options.some((opt) => opt.toLowerCase().includes(q))
        );
      });
  }, [rows, searchQuery, chapterFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / DIALOG_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = React.useMemo(
    () =>
      filteredRows.slice(
        (safePage - 1) * DIALOG_PAGE_SIZE,
        safePage * DIALOG_PAGE_SIZE,
      ),
    [filteredRows, safePage],
  );

  const filteredViewItems = React.useMemo(() => {
    const items = payload?.items ?? [];
    const q = searchQuery.trim().toLowerCase();
    return items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => {
        if (chapterFilter && (item.chapterId ?? "") !== chapterFilter) return false;
        if (!q) return true;
        return (
          item.prompt.toLowerCase().includes(q) ||
          (item.answer ?? "").toLowerCase().includes(q) ||
          (item.options ?? []).some((opt) => opt.toLowerCase().includes(q))
        );
      });
  }, [payload?.items, searchQuery, chapterFilter]);

  const totalViewPages = Math.max(
    1,
    Math.ceil(filteredViewItems.length / DIALOG_PAGE_SIZE),
  );
  const safeViewPage = Math.min(page, totalViewPages);
  const pagedViewItems = React.useMemo(
    () =>
      filteredViewItems.slice(
        (safeViewPage - 1) * DIALOG_PAGE_SIZE,
        safeViewPage * DIALOG_PAGE_SIZE,
      ),
    [filteredViewItems, safeViewPage],
  );

  function addRow() {
    if (rows.length >= MAX_SECTION_ITEMS) {
      toast.error(t("This section already has the maximum number of items."));
      return;
    }
    setSearchQuery("");
    setChapterFilter("");
    setPage(Math.ceil((rows.length + 1) / DIALOG_PAGE_SIZE));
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
            ...(row.imageUrls.length > 0 ? { imageUrls: row.imageUrls } : {}),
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
          ...(row.imageUrls.length > 0 ? { imageUrls: row.imageUrls } : {}),
          options,
          ...(found >= 0
            ? { correctIndex: found, answer: options[found] }
            : {}),
          ...(row.chapterId ? { chapterId: row.chapterId } : {}),
        };
      }
      const cleanVm =
        row.verticalMath &&
        row.verticalMath.numbers.filter((n) => n.trim()).length >= 2
          ? {
              numbers: row.verticalMath.numbers
                .map((n) => n.trim())
                .filter(Boolean),
              operator: row.verticalMath.operator,
            }
          : undefined;
      return {
        ...(original?.options ? { options: original.options } : {}),
        ...(typeof original?.correctIndex === "number"
          ? { correctIndex: original.correctIndex }
          : {}),
        ...(original?.meta ? { meta: original.meta } : {}),
        prompt:
          row.prompt.trim() || (cleanVm ? formatVerticalMathPrompt(cleanVm) : ""),
        ...(row.imageUrls.length > 0 ? { imageUrls: row.imageUrls } : {}),
        ...(cleanVm ? { verticalMath: cleanVm } : {}),
        ...(row.writingGrid && row.writingGrid.cells.length > 0
          ? { writingGrid: row.writingGrid }
          : {}),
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
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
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
            {(payload?.items.length ?? 0) > 8 ? (
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-44 flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={searchQuery}
                    onChange={(event) => {
                      setSearchQuery(event.target.value);
                      setPage(1);
                    }}
                    placeholder={t("Search")}
                    className="h-9 pl-8 pr-8 text-sm"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery("");
                        setPage(1);
                      }}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <X className="size-3.5" />
                    </button>
                  ) : null}
                </div>
                {chapters.length > 0 ? (
                  <select
                    aria-label={t("Chapter")}
                    value={chapterFilter}
                    onChange={(event) => {
                      setChapterFilter(event.target.value);
                      setPage(1);
                    }}
                    className="font-bengali h-9 rounded-full border border-border/70 bg-background px-3 text-xs"
                  >
                    <option value="">{t("All chapters")}</option>
                    {chapters.map((chapter) => (
                      <option key={chapter.id} value={chapter.id}>
                        {chapter.titleBn || chapter.title}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>
            ) : null}
            <ol className="flex flex-col gap-1.5 text-sm">
              {pagedViewItems.map(({ item, index }) => (
                <li key={index} className="flex gap-2">
                  <span className="shrink-0 text-muted-foreground">
                    ({groupItemLabel(index, true)})
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col">
                    {item.verticalMath ? (
                      <div className="py-0.5">
                        <VerticalMath data={item.verticalMath} compact />
                      </div>
                    ) : (
                      <span className="font-bengali">
                        <MathText text={item.prompt} />
                      </span>
                    )}
                    {item.writingGrid ? (
                      <div className="mt-1">
                        <WritingGridView data={item.writingGrid} compact />
                      </div>
                    ) : null}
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
            {totalViewPages > 1 ? (
              <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2 text-xs text-muted-foreground">
                <span className="tabular-nums">
                  {(safeViewPage - 1) * DIALOG_PAGE_SIZE + 1}–
                  {Math.min(safeViewPage * DIALOG_PAGE_SIZE, filteredViewItems.length)}{" "}
                  / {filteredViewItems.length}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={safeViewPage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="size-3.5" />
                    {t("Previous")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={safeViewPage >= totalViewPages}
                    onClick={() => setPage((p) => Math.min(totalViewPages, p + 1))}
                  >
                    {t("Next")}
                    <ChevronRight className="size-3.5" />
                  </Button>
                </div>
              </div>
            ) : null}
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
              {rows.length > 8 ? (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-44 flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={searchQuery}
                      onChange={(event) => {
                        setSearchQuery(event.target.value);
                        setPage(1);
                      }}
                      placeholder={t("Search")}
                      className="h-9 pl-8 pr-8 text-sm"
                    />
                    {searchQuery ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery("");
                          setPage(1);
                        }}
                        className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      >
                        <X className="size-3.5" />
                      </button>
                    ) : null}
                  </div>
                  {chapters.length > 0 ? (
                    <select
                      aria-label={t("Chapter")}
                      value={chapterFilter}
                      onChange={(event) => {
                        setChapterFilter(event.target.value);
                        setPage(1);
                      }}
                      className="font-bengali h-9 rounded-full border border-border/70 bg-background px-3 text-xs"
                    >
                      <option value="">{t("All chapters")}</option>
                      {chapters.map((chapter) => (
                        <option key={chapter.id} value={chapter.id}>
                          {chapter.titleBn || chapter.title}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>
              ) : null}
              <div className="flex flex-col gap-2">
                {pagedRows.map(({ row, index }) => (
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
                    <div className="col-span-full flex flex-wrap items-center gap-1.5 pl-1 text-xs">
                      <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border bg-surface px-2 py-1 text-[11px] font-medium text-foreground hover:bg-accent">
                        <ImagePlus className="size-3.5" />
                        <span>{t("Image")}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="sr-only"
                          onChange={(e) => {
                            handleImageFile(row.key, e.target.files?.[0]);
                            e.target.value = "";
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          update(
                            row.key,
                            "prompt",
                            `${row.prompt}${row.prompt && !row.prompt.endsWith(" ") ? " " : ""}□ `,
                          )
                        }
                        className="rounded-lg border border-border bg-white px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-surface hover:text-foreground"
                      >
                        + □ {t("Blank box")}
                      </button>
                      {!isMcq ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              updateVerticalMath(
                                row.key,
                                row.verticalMath
                                  ? null
                                  : parseInlineToVerticalMath(row.prompt),
                              )
                            }
                            className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                              row.verticalMath
                                ? "border-brand bg-brand/10 text-brand"
                                : "border-border bg-white text-muted-foreground hover:bg-surface hover:text-foreground"
                            }`}
                          >
                            ± {t("Vertical math")}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateWritingGrid(
                                row.key,
                                row.writingGrid
                                  ? null
                                  : {
                                      columns: 8,
                                      cells: Array.from({ length: 16 }, () => ""),
                                    },
                              )
                            }
                            className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${
                              row.writingGrid
                                ? "border-brand bg-brand/10 text-brand"
                                : "border-border bg-white text-muted-foreground hover:bg-surface hover:text-foreground"
                            }`}
                          >
                            ⊞ {t("Box grid")}
                          </button>
                        </>
                      ) : null}
                      {QUICK_SHAPES.map((shape) => (
                        <button
                          key={shape.label}
                          type="button"
                          onClick={() => addImage(row.key, svgDataUrl(shape.svg))}
                          className="rounded-lg border border-border bg-white px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-surface hover:text-foreground"
                        >
                          + {t(shape.label)}
                        </button>
                      ))}
                      {row.imageUrls.map((url, imgIdx) => (
                        <div
                          key={imgIdx}
                          className="relative inline-flex items-center gap-1 rounded-lg border border-border bg-white p-1"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={url} alt="" className="h-8 w-auto object-contain" />
                          <button
                            type="button"
                            onClick={() => removeImage(row.key, imgIdx)}
                            className="rounded-full p-0.5 text-muted-foreground hover:bg-surface hover:text-foreground"
                            aria-label={t("Remove image")}
                          >
                            <X className="size-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                    {row.verticalMath ? (
                      <div className="col-span-full pl-1">
                        <VerticalMathInputs
                          value={row.verticalMath}
                          onChange={(next) => updateVerticalMath(row.key, next)}
                        />
                      </div>
                    ) : null}
                    {row.writingGrid ? (
                      <div className="col-span-full pl-1">
                        <WritingGridInputs
                          value={row.writingGrid}
                          onChange={(next) => updateWritingGrid(row.key, next)}
                        />
                      </div>
                    ) : null}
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
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addRow}
                  disabled={rows.length >= MAX_SECTION_ITEMS}
                >
                  <Plus />
                  {t("Add more")}
                </Button>
                {totalPages > 1 ? (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="tabular-nums">
                      {(safePage - 1) * DIALOG_PAGE_SIZE + 1}–
                      {Math.min(safePage * DIALOG_PAGE_SIZE, filteredRows.length)} /{" "}
                      {filteredRows.length}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={safePage <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                      >
                        <ChevronLeft className="size-3.5" />
                        {t("Previous")}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={safePage >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      >
                        {t("Next")}
                        <ChevronRight className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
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
