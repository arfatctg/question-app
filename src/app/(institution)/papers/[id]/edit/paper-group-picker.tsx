"use client";

import * as React from "react";
import {
  AlertTriangle,
  Check,
  ImagePlus,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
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
import type { GroupPoolItem } from "@/lib/group-queries";
import {
  formatVerticalMathPrompt,
  groupItemLabel,
  type GroupItem,
  type GroupLayout,
  type SectionTypeOption,
  type VerticalMath as VerticalMathData,
  type WritingGrid,
} from "@/lib/group-kinds";
import { generateGroupItems, saveGroupSection } from "@/lib/group-actions";
import type { PaperQuestionSnapshot } from "@/lib/paper-types";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import {
  MAX_GROUP_ITEMS,
  normalizeForCompare,
  stripHtml,
} from "@/lib/questions";
import { MAX_PAPER_ITEMS } from "@/lib/paper-utils";
import { cn } from "@/lib/utils";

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

export type GroupCandidate = {
  key: string;
  prompt: string;
  answer: string;
  meta?: string;
  imageUrls?: string[];
  verticalMath?: VerticalMathData;
  writingGrid?: WritingGrid;
  options?: string[];
  correctIndex?: number;
  chapterId?: string;
  bank?: "global" | "library";
  source: "saved" | "own" | "ai";
};

export type ChapterOption = { id: string; title: string; titleBn: string | null };

export type GroupPickerSaved = {
  questionId: string;
  snapshot: PaperQuestionSnapshot;
  marks: number;
};

/** Builds the picker list from the edited section first, then the saved pool. */
export function seedGroupPicker(
  pool: GroupPoolItem[],
  initialItems: GroupItem[],
): { candidates: GroupCandidate[]; selected: string[] } {
  const candidates: GroupCandidate[] = [];
  const seen = new Map<string, GroupCandidate>();
  let seq = 0;

  const push = (entry: Omit<GroupCandidate, "key">) => {
    const normalized = normalizeForCompare(entry.prompt);
    if (
      !normalized &&
      !(entry.imageUrls && entry.imageUrls.length > 0) &&
      !entry.verticalMath &&
      !entry.writingGrid
    ) {
      return;
    }
    if (normalized) {
      const existing = seen.get(normalized);
      if (existing) {
        if (!existing.imageUrls?.length && entry.imageUrls?.length) {
          existing.imageUrls = entry.imageUrls;
        }
        if (!existing.verticalMath && entry.verticalMath) {
          existing.verticalMath = entry.verticalMath;
        }
        if (!existing.writingGrid && entry.writingGrid) {
          existing.writingGrid = entry.writingGrid;
        }
        return;
      }
    }
    const created: GroupCandidate = { ...entry, key: `c${seq++}` };
    if (normalized) seen.set(normalized, created);
    candidates.push(created);
  };

  for (const item of initialItems) {
    const imgs = [
      ...(item.imageUrls ?? []),
      ...(item.imageUrl && !(item.imageUrls ?? []).includes(item.imageUrl)
        ? [item.imageUrl]
        : []),
    ];
    push({
      prompt: item.prompt,
      answer: item.answer ?? "",
      ...(item.meta ? { meta: item.meta } : {}),
      ...(imgs.length > 0 ? { imageUrls: imgs } : {}),
      ...(item.verticalMath ? { verticalMath: item.verticalMath } : {}),
      ...(item.writingGrid ? { writingGrid: item.writingGrid } : {}),
      ...(item.options ? { options: item.options } : {}),
      ...(typeof item.correctIndex === "number"
        ? { correctIndex: item.correctIndex }
        : {}),
      ...(item.chapterId ? { chapterId: item.chapterId } : {}),
      source: "saved",
    });
  }

  const selected = candidates.map((entry) => entry.key);

  for (const item of pool) {
    push({
      prompt: item.prompt,
      answer: item.answer,
      ...(item.imageUrls?.length ? { imageUrls: item.imageUrls } : {}),
      ...(item.verticalMath ? { verticalMath: item.verticalMath } : {}),
      ...(item.writingGrid ? { writingGrid: item.writingGrid } : {}),
      ...(item.options ? { options: item.options } : {}),
      ...(typeof item.correctIndex === "number"
        ? { correctIndex: item.correctIndex }
        : {}),
      ...(item.chapterId ? { chapterId: item.chapterId } : {}),
      bank: item.bank,
      source: "saved",
    });
  }

  return { candidates, selected };
}

function candidateToItem(entry: GroupCandidate): GroupItem {
  return {
    prompt: entry.prompt,
    ...(entry.answer ? { answer: entry.answer } : {}),
    ...(entry.meta ? { meta: entry.meta } : {}),
    ...(entry.imageUrls?.length ? { imageUrls: entry.imageUrls } : {}),
    ...(entry.verticalMath ? { verticalMath: entry.verticalMath } : {}),
    ...(entry.writingGrid ? { writingGrid: entry.writingGrid } : {}),
    ...(entry.options ? { options: entry.options } : {}),
    ...(typeof entry.correctIndex === "number"
      ? { correctIndex: entry.correctIndex }
      : {}),
    ...(entry.chapterId ? { chapterId: entry.chapterId } : {}),
  };
}

export function PaperGroupPicker({
  open,
  onOpenChange,
  paperId,
  kind,
  bengali,
  pool,
  chapters,
  initialItems,
  initialPerItemMarks,
  initialChoose,
  initialInstruction,
  initialLayout,
  replaceQuestionId,
  usedPrompts,
  canGenerate,
  blocked,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  paperId: string;
  kind: SectionTypeOption;
  bengali: boolean;
  pool: GroupPoolItem[];
  chapters: ChapterOption[];
  initialItems: GroupItem[];
  initialPerItemMarks: number;
  initialChoose: number | null;
  initialInstruction: string;
  initialLayout: GroupLayout;
  replaceQuestionId: string | null;
  /** Normalised prompts already used by the other sections of this paper. */
  usedPrompts: Set<string>;
  canGenerate: boolean;
  blocked: boolean;
  onSaved: (saved: GroupPickerSaved) => void;
}) {
  const t = useT();
  const [seed] = React.useState(() => seedGroupPicker(pool, initialItems));
  const [candidates, setCandidates] = React.useState(seed.candidates);
  const [selected, setSelected] = React.useState(() => new Set(seed.selected));
  const [query, setQuery] = React.useState("");
  const [chapterFilter, setChapterFilter] = React.useState("all");
  const [bankFilter, setBankFilter] = React.useState<
    "all" | "global" | "library"
  >("all");
  const [perItemMarks, setPerItemMarks] = React.useState(
    String(initialPerItemMarks),
  );
  const [choose, setChoose] = React.useState(
    initialChoose != null ? String(initialChoose) : "",
  );
  const [instruction, setInstruction] = React.useState(initialInstruction);
  const [layout, setLayout] = React.useState<GroupLayout>(initialLayout);
  const [manualPrompt, setManualPrompt] = React.useState("");
  const [manualAnswer, setManualAnswer] = React.useState("");
  const [manualImageUrls, setManualImageUrls] = React.useState<string[]>([]);
  const [manualVerticalMath, setManualVerticalMath] =
    React.useState<VerticalMathData | null>(null);
  const [manualWritingGrid, setManualWritingGrid] =
    React.useState<WritingGrid | null>(null);
  const [aiCount, setAiCount] = React.useState(
    String(Math.min(30, Math.max(kind.defaultChoose, 10))),
  );
  const [generating, setGenerating] = React.useState(false);
  const [applying, setApplying] = React.useState(false);
  const [selectedOnly, setSelectedOnly] = React.useState(false);
  const [editingKey, setEditingKey] = React.useState<string | null>(null);
  const [editPrompt, setEditPrompt] = React.useState("");
  const [editAnswer, setEditAnswer] = React.useState("");
  const [editImageUrls, setEditImageUrls] = React.useState<string[]>([]);
  const [editVerticalMath, setEditVerticalMath] =
    React.useState<VerticalMathData | null>(null);
  const [editWritingGrid, setEditWritingGrid] =
    React.useState<WritingGrid | null>(null);
  const seqRef = React.useRef(candidates.length);

  const selectedCandidates = React.useMemo(
    () => candidates.filter((entry) => selected.has(entry.key)),
    [candidates, selected],
  );

  const parsedMarks = Number.parseFloat(perItemMarks);
  const marksPerItem =
    Number.isFinite(parsedMarks) && parsedMarks > 0
      ? Math.min(parsedMarks, 100)
      : kind.perItemMarks;

  const parsedChoose = Number.parseInt(choose, 10);
  const requested =
    Number.isFinite(parsedChoose) && parsedChoose >= 1
      ? parsedChoose
      : selectedCandidates.length;
  const needed = Math.max(
    0,
    Math.min(requested, selectedCandidates.length),
  );
  const totalMarks = Math.round(marksPerItem * needed * 2) / 2;
  const number = (value: number | string) =>
    bengali ? toBengaliDigits(value) : String(value);
  const formula = `${number(marksPerItem)}×${number(needed)}=${number(totalMarks)}`;

  const chapterTitle = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const chapter of chapters) {
      map.set(chapter.id, chapter.titleBn || chapter.title);
    }
    return map;
  }, [chapters]);

  const visible = React.useMemo(() => {
    const base = selectedOnly
      ? candidates.filter((entry) => selected.has(entry.key))
      : candidates;
    const inBank =
      bankFilter === "all"
        ? base
        : base.filter((entry) => {
            if (entry.source === "own") return bankFilter === "library";
            if (entry.source === "ai") return true;
            return (entry.bank ?? "library") === bankFilter;
          });
    const inChapter =
      chapterFilter === "all"
        ? inBank
        : inBank.filter((entry) => entry.chapterId === chapterFilter);
    const needle = normalizeForCompare(query);
    if (!needle) return inChapter;
    return inChapter.filter((entry) =>
      normalizeForCompare(`${entry.prompt} ${entry.answer}`).includes(needle),
    );
  }, [candidates, query, bankFilter, chapterFilter, selectedOnly, selected]);

  function startEdit(entry: GroupCandidate) {
    setEditingKey(entry.key);
    setEditPrompt(stripHtml(entry.prompt));
    setEditAnswer(stripHtml(entry.answer));
    setEditImageUrls(entry.imageUrls ? [...entry.imageUrls] : []);
    setEditVerticalMath(
      entry.verticalMath
        ? {
            numbers: [...entry.verticalMath.numbers],
            operator: entry.verticalMath.operator,
          }
        : null,
    );
    setEditWritingGrid(
      entry.writingGrid
        ? { ...entry.writingGrid, cells: [...entry.writingGrid.cells] }
        : null,
    );
  }

  function saveEdit(key: string) {
    const cleanVm =
      editVerticalMath &&
      editVerticalMath.numbers.filter((n) => n.trim()).length >= 2
        ? {
            numbers: editVerticalMath.numbers
              .map((n) => n.trim())
              .filter(Boolean),
            operator: editVerticalMath.operator,
          }
        : undefined;
    const cleanGrid =
      editWritingGrid && editWritingGrid.cells.length > 0
        ? editWritingGrid
        : undefined;
    const nextPrompt =
      editPrompt.trim() || (cleanVm ? formatVerticalMathPrompt(cleanVm) : "");
    if (!nextPrompt && editImageUrls.length === 0 && !cleanVm && !cleanGrid) {
      return;
    }
    setCandidates((prev) =>
      prev.map((entry) =>
        entry.key === key
          ? {
              ...entry,
              prompt: nextPrompt,
              answer: editAnswer.trim(),
              imageUrls: editImageUrls.length > 0 ? [...editImageUrls] : undefined,
              verticalMath: cleanVm,
              writingGrid: cleanGrid,
            }
          : entry,
      ),
    );
    setEditingKey(null);
  }

  function readImageFile(file: File | undefined, onUrl: (url: string) => void) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.error(t("Image must be under 2 MB."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") onUrl(reader.result);
    };
    reader.readAsDataURL(file);
  }

  function toggle(key: string, on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  function autoSelect() {
    const target = Math.min(kind.defaultChoose, MAX_GROUP_ITEMS);
    const next = new Set<string>();
    for (const entry of visible) {
      if (next.size >= target) break;
      if (usedPrompts.has(normalizeForCompare(entry.prompt))) continue;
      next.add(entry.key);
    }
    setSelected(next);
  }

  function addManual() {
    const cleanVm =
      manualVerticalMath &&
      manualVerticalMath.numbers.filter((n) => n.trim()).length >= 2
        ? {
            numbers: manualVerticalMath.numbers
              .map((n) => n.trim())
              .filter(Boolean),
            operator: manualVerticalMath.operator,
          }
        : undefined;
    const cleanGrid =
      manualWritingGrid && manualWritingGrid.cells.length > 0
        ? manualWritingGrid
        : undefined;
    const prompt =
      manualPrompt.trim() || (cleanVm ? formatVerticalMathPrompt(cleanVm) : "");
    if (!prompt && manualImageUrls.length === 0 && !cleanVm && !cleanGrid) return;
    if (selected.size >= MAX_GROUP_ITEMS) {
      toast.error(
        t("A section can hold at most {limit} items.", {
          limit: MAX_GROUP_ITEMS,
        }),
      );
      return;
    }
    const normalized = normalizeForCompare(prompt);
    if (normalized && usedPrompts.has(normalized)) {
      toast.error(t("This item is already used in another section."));
      return;
    }
    const existing = normalized
      ? candidates.find(
          (entry) => normalizeForCompare(entry.prompt) === normalized,
        )
      : undefined;
    if (existing) {
      setSelected((prev) => new Set(prev).add(existing.key));
    } else {
      const key = `m${seqRef.current++}`;
      setCandidates((prev) => [
        ...prev,
        {
          key,
          prompt,
          answer: manualAnswer.trim(),
          ...(manualImageUrls.length > 0 ? { imageUrls: manualImageUrls } : {}),
          ...(cleanVm ? { verticalMath: cleanVm } : {}),
          ...(cleanGrid ? { writingGrid: cleanGrid } : {}),
          ...(chapterFilter !== "all" ? { chapterId: chapterFilter } : {}),
          source: "own",
        },
      ]);
      setSelected((prev) => new Set(prev).add(key));
    }
    setManualPrompt("");
    setManualAnswer("");
    setManualImageUrls([]);
    setManualVerticalMath(null);
    setManualWritingGrid(null);
  }

  async function generateMore() {
    const count = Math.min(
      30,
      Math.max(1, Math.round(Number.parseInt(aiCount, 10)) || 1),
    );
    setGenerating(true);
    try {
      const result = await generateGroupItems({
        paperId,
        groupKind: kind.key,
        count,
        avoid: candidates
          .map((entry) => stripHtml(entry.prompt))
          .filter(Boolean)
          .slice(0, 120),
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const known = new Set(
        candidates.map((entry) => normalizeForCompare(entry.prompt)),
      );
      const added: GroupCandidate[] = [];
      for (const item of result.items) {
        const normalized = normalizeForCompare(item.prompt);
        if (!normalized || known.has(normalized)) continue;
        known.add(normalized);
        added.push({
          key: `m${seqRef.current++}`,
          prompt: item.prompt,
          answer: item.answer ?? "",
          ...(item.meta ? { meta: item.meta } : {}),
          ...(item.options ? { options: item.options } : {}),
          ...(typeof item.correctIndex === "number"
            ? { correctIndex: item.correctIndex }
            : {}),
          ...(chapterFilter !== "all" ? { chapterId: chapterFilter } : {}),
          source: "ai",
        });
      }
      if (added.length === 0) {
        toast.info(t("No new items came back. Try again."));
        return;
      }
      setCandidates((prev) => [...prev, ...added]);
      toast.success(t("{count} items added.", { count: added.length }));
    } catch {
      toast.error(t("The AI could not be reached. Try again."));
    } finally {
      setGenerating(false);
    }
  }

  async function apply() {
    if (selectedCandidates.length === 0) {
      toast.error(t("Pick at least one item."));
      return;
    }
    if (blocked) {
      toast.error(
        t("This paper has reached the {count}-question limit.", {
          count: MAX_PAPER_ITEMS,
        }),
      );
      return;
    }
    setApplying(true);
    try {
      const parsed = Number.parseInt(choose, 10);
      const chooseValue =
        choose.trim() && Number.isFinite(parsed) && parsed >= 1
          ? Math.min(parsed, selectedCandidates.length)
          : null;
      const result = await saveGroupSection({
        paperId,
        replaceQuestionId,
        groupKind: kind.key,
        items: selectedCandidates.map(candidateToItem),
        perItemMarks: marksPerItem,
        choose: chooseValue,
        instruction: instruction.trim() ? instruction.trim() : null,
        layout,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      onSaved({
        questionId: result.questionId,
        snapshot: result.snapshot,
        marks: result.marks,
      });
      onOpenChange(false);
    } catch {
      toast.error(t("Could not reach the server. Your changes are still here."));
    } finally {
      setApplying(false);
    }
  }

  const savedCount = candidates.filter(
    (entry) => entry.source === "saved",
  ).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {t("Choose questions")} — {bengali ? kind.labelBn : kind.label}
          </DialogTitle>
          <DialogDescription>
            {bengali ? kind.instructionBn : kind.instruction}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={t("Question source")}
            className="inline-flex items-center gap-0.5 rounded-xl border border-border/70 bg-surface p-0.5"
          >
            {(
              [
                { value: "all", label: t("All") },
                { value: "global", label: t("Global") },
                { value: "library", label: t("My library") },
              ] as const
            ).map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setBankFilter(option.value)}
                className={cn(
                  "rounded-lg px-2.5 py-1 text-xs font-semibold transition",
                  bankFilter === option.value
                    ? "bg-brand text-brand-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
          {chapters.length > 0 ? (
            <select
              aria-label={t("Filter by chapter")}
              value={chapterFilter === "all" ? "" : chapterFilter}
              onChange={(event) =>
                setChapterFilter(event.target.value || "all")
              }
              className="w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-xs sm:w-52"
            >
              <option value="">{t("All chapters")}</option>
              {chapters.map((chapter) => (
                <option key={chapter.id} value={chapter.id}>
                  {chapter.titleBn || chapter.title}
                </option>
              ))}
            </select>
          ) : null}
          <div className="relative min-w-[12rem] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label={t("Search items…")}
              placeholder={t("Search items…")}
              value={query}
              maxLength={120}
              onChange={(event) => setQuery(event.target.value)}
              className="pl-8"
            />
          </div>
          <button
            type="button"
            onClick={() => setSelectedOnly((v) => !v)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium transition",
              selectedOnly
                ? "border-brand bg-brand/10 text-brand"
                : "border-border bg-surface text-muted-foreground hover:text-foreground",
            )}
          >
            {t("Selected")} ({number(selectedCandidates.length)})
          </button>
          <Badge variant="outline">
            {t("Needed")} {number(needed)}
          </Badge>
          <span className="rounded-full bg-surface px-2.5 py-0.5 text-xs tabular-nums text-muted-foreground">
            {formula}
          </span>
        </div>

        <div className="max-h-[42vh] overflow-y-auto rounded-2xl border border-border/60">
          {candidates.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              {t(
                "No items yet. Add your own below or generate with AI.",
              )}
            </p>
          ) : visible.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              {t("No questions match that search.")}
            </p>
          ) : (
            <ul className="divide-y divide-border/50">
              {visible.map((entry) => {
                const position = candidates.indexOf(entry);
                const normalized = normalizeForCompare(entry.prompt);
                const usedElsewhere = usedPrompts.has(normalized);
                const isSelected = selected.has(entry.key);
                const full = selected.size >= MAX_GROUP_ITEMS;
                const disabled = usedElsewhere || (!isSelected && full);
                const isEditing = editingKey === entry.key;
                return (
                  <li key={entry.key}>
                    {isEditing ? (
                      <div className="flex flex-col gap-2 bg-surface/60 px-3 py-2.5">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                          <Input
                            value={editPrompt}
                            onChange={(e) => setEditPrompt(e.target.value)}
                            placeholder={t("Item")}
                            className="h-9 flex-1 bg-white"
                          />
                          <Input
                            value={editAnswer}
                            onChange={(e) => setEditAnswer(e.target.value)}
                            placeholder={t("Answer (optional)")}
                            className="h-9 flex-1 bg-white"
                          />
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="brand"
                              aria-label={t("Save")}
                              onClick={() => saveEdit(entry.key)}
                            >
                              <Check className="size-4" />
                            </Button>
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              aria-label={t("Cancel")}
                              onClick={() => setEditingKey(null)}
                            >
                              <X className="size-4" />
                            </Button>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border bg-white px-2 py-1 text-[11px] font-medium text-foreground hover:bg-accent">
                            <ImagePlus className="size-3.5" />
                            <span>{t("Image")}</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="sr-only"
                              onChange={(e) => {
                                readImageFile(e.target.files?.[0], (url) =>
                                  setEditImageUrls((prev) =>
                                    prev.length < 10 ? [...prev, url] : prev,
                                  ),
                                );
                                e.target.value = "";
                              }}
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setEditPrompt((prev) => `${prev}${prev && !prev.endsWith(" ") ? " " : ""}□ `)
                            }
                            className="rounded-lg border border-border bg-white px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-surface hover:text-foreground"
                          >
                            + □ {t("Blank box")}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setEditVerticalMath((prev) =>
                                prev ? null : parseInlineToVerticalMath(editPrompt),
                              )
                            }
                            className={cn(
                              "rounded-lg border px-2 py-1 text-[11px] font-medium",
                              editVerticalMath
                                ? "border-brand bg-brand/10 text-brand"
                                : "border-border bg-white text-muted-foreground hover:bg-surface hover:text-foreground",
                            )}
                          >
                            ± {t("Vertical math")}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setEditWritingGrid((prev) =>
                                prev
                                  ? null
                                  : {
                                      columns: 8,
                                      cells: Array.from({ length: 16 }, () => ""),
                                    },
                              )
                            }
                            className={cn(
                              "rounded-lg border px-2 py-1 text-[11px] font-medium",
                              editWritingGrid
                                ? "border-brand bg-brand/10 text-brand"
                                : "border-border bg-white text-muted-foreground hover:bg-surface hover:text-foreground",
                            )}
                          >
                            ⊞ {t("Box grid")}
                          </button>
                          {QUICK_SHAPES.map((shape) => (
                            <button
                              key={shape.label}
                              type="button"
                              onClick={() =>
                                setEditImageUrls((prev) =>
                                  prev.length < 10
                                    ? [...prev, svgDataUrl(shape.svg)]
                                    : prev,
                                )
                              }
                              className="rounded-lg border border-border bg-white px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-surface hover:text-foreground"
                            >
                              + {t(shape.label)}
                            </button>
                          ))}
                          {editImageUrls.map((url, imgIdx) => (
                            <div
                              key={imgIdx}
                              className="inline-flex items-center gap-1 rounded-lg border border-border bg-white p-1"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={url} alt="" className="h-7 w-auto object-contain" />
                              <button
                                type="button"
                                onClick={() =>
                                  setEditImageUrls((prev) =>
                                    prev.filter((_, i) => i !== imgIdx),
                                  )
                                }
                                className="rounded-full p-0.5 text-muted-foreground hover:bg-surface hover:text-foreground"
                                aria-label={t("Remove image")}
                              >
                                <X className="size-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                        {editVerticalMath ? (
                          <VerticalMathInputs
                            value={editVerticalMath}
                            onChange={setEditVerticalMath}
                          />
                        ) : null}
                        {editWritingGrid ? (
                          <WritingGridInputs
                            value={editWritingGrid}
                            onChange={setEditWritingGrid}
                          />
                        ) : null}
                      </div>
                    ) : (
                      <div
                        className={cn(
                          "flex items-start gap-2.5 px-3 py-2 transition hover:bg-surface/70",
                          disabled && "opacity-60",
                        )}
                      >
                        <label
                          className={cn(
                            "flex min-w-0 flex-1 cursor-pointer items-start gap-2.5",
                            disabled && "cursor-not-allowed",
                          )}
                        >
                          <input
                            type="checkbox"
                            className="mt-1 size-4 accent-brand"
                            checked={isSelected}
                            disabled={disabled}
                            onChange={(event) =>
                              toggle(entry.key, event.target.checked)
                            }
                          />
                          <span className="mt-0.5 w-6 shrink-0 text-xs text-muted-foreground">
                            ({groupItemLabel(position, bengali)})
                          </span>
                          <span className="min-w-0 flex-1">
                            {entry.verticalMath ? (
                              <span className="block py-0.5 text-sm">
                                <VerticalMath data={entry.verticalMath} compact />
                              </span>
                            ) : (
                              <span className="block text-sm leading-relaxed">
                                <MathText text={stripHtml(entry.prompt)} />
                              </span>
                            )}
                            {entry.writingGrid ? (
                              <span className="mt-1 block">
                                <WritingGridView data={entry.writingGrid} compact />
                              </span>
                            ) : null}
                            {entry.imageUrls?.length ? (
                              <span className="mt-1.5 flex flex-wrap items-center gap-2">
                                {entry.imageUrls.map((url, imgIdx) => (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    key={imgIdx}
                                    src={url}
                                    alt=""
                                    className="h-9 w-auto rounded border border-border/60 bg-white p-0.5 object-contain"
                                  />
                                ))}
                              </span>
                            ) : null}
                            {entry.answer ? (
                              <span className="block text-xs text-muted-foreground">
                                <MathText text={stripHtml(entry.answer)} />
                              </span>
                            ) : null}
                          </span>
                        </label>
                        <div className="flex shrink-0 flex-wrap items-center gap-1">
                          {entry.chapterId && chapterTitle.get(entry.chapterId) ? (
                            <Badge variant="outline">
                              {chapterTitle.get(entry.chapterId)}
                            </Badge>
                          ) : null}
                          {usedElsewhere ? (
                            <Badge variant="warning">{t("Already used")}</Badge>
                          ) : null}
                          {entry.source === "ai" ? (
                            <Badge variant="brand">{t("AI")}</Badge>
                          ) : entry.source === "own" ? (
                            <Badge variant="outline">{t("Yours")}</Badge>
                          ) : (
                            <Badge variant="muted">{t("Saved")}</Badge>
                          )}
                          <Button
                            type="button"
                            size="icon-sm"
                            variant="ghost"
                            aria-label={t("Edit")}
                            onClick={() => startEdit(entry)}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={autoSelect}
            disabled={candidates.length === 0}
          >
            <Wand2 />
            {t("Auto-select")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setSelected(new Set())}
            disabled={selected.size === 0}
          >
            {t("Clear")}
          </Button>
          <span className="text-xs text-muted-foreground">
            {savedCount > 0
              ? t("{count} saved items in this list.", { count: savedCount })
              : null}
          </span>
          {canGenerate ? (
            <div className="ml-auto flex items-center gap-1.5">
              <Input
                aria-label={t("How many to generate")}
                type="number"
                inputMode="numeric"
                min={1}
                max={30}
                value={aiCount}
                onChange={(event) => setAiCount(event.target.value)}
                className="h-8 w-16 px-2 text-center tabular-nums"
              />
              <Button
                type="button"
                variant="brand"
                size="sm"
                onClick={() => void generateMore()}
                disabled={generating}
              >
                {generating ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Sparkles />
                )}
                {t("Generate more with AI")}
              </Button>
            </div>
          ) : null}
        </div>

        <div className="flex flex-col gap-2.5 rounded-2xl bg-surface/60 p-3">
          <span className="text-xs font-medium text-muted-foreground">
            {t("Add your own item")}
          </span>
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              addManual();
            }}
          >
            <Input
              aria-label={t("Item")}
              placeholder={t("Item")}
              value={manualPrompt}
              maxLength={300}
              onChange={(event) => setManualPrompt(event.target.value)}
              className="flex-1"
            />
            <Input
              aria-label={t("Answer (optional)")}
              placeholder={t("Answer (optional)")}
              value={manualAnswer}
              maxLength={300}
              onChange={(event) => setManualAnswer(event.target.value)}
              className="flex-1"
            />
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={
                !manualPrompt.trim() &&
                manualImageUrls.length === 0 &&
                !(manualWritingGrid && manualWritingGrid.cells.length > 0) &&
                !(
                  manualVerticalMath &&
                  manualVerticalMath.numbers.filter((n) => n.trim()).length >= 2
                )
              }
            >
              <Plus />
              {t("Add")}
            </Button>
          </form>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border bg-white px-2 py-1 text-[11px] font-medium text-foreground hover:bg-accent">
              <ImagePlus className="size-3.5" />
              <span>{t("Image")}</span>
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => {
                  readImageFile(e.target.files?.[0], (url) =>
                    setManualImageUrls((prev) =>
                      prev.length < 10 ? [...prev, url] : prev,
                    ),
                  );
                  e.target.value = "";
                }}
              />
            </label>
            <button
              type="button"
              onClick={() =>
                setManualPrompt((prev) => `${prev}${prev && !prev.endsWith(" ") ? " " : ""}□ `)
              }
              className="rounded-lg border border-border bg-white px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-surface hover:text-foreground"
            >
              + □ {t("Blank box")}
            </button>
            <button
              type="button"
              onClick={() =>
                setManualVerticalMath((prev) =>
                  prev ? null : parseInlineToVerticalMath(manualPrompt),
                )
              }
              className={cn(
                "rounded-lg border px-2 py-1 text-[11px] font-medium",
                manualVerticalMath
                  ? "border-brand bg-brand/10 text-brand"
                  : "border-border bg-white text-muted-foreground hover:bg-surface hover:text-foreground",
              )}
            >
              ± {t("Vertical math")}
            </button>
            <button
              type="button"
              onClick={() =>
                setManualWritingGrid((prev) =>
                  prev
                    ? null
                    : {
                        columns: 8,
                        cells: Array.from({ length: 16 }, () => ""),
                      },
                )
              }
              className={cn(
                "rounded-lg border px-2 py-1 text-[11px] font-medium",
                manualWritingGrid
                  ? "border-brand bg-brand/10 text-brand"
                  : "border-border bg-white text-muted-foreground hover:bg-surface hover:text-foreground",
              )}
            >
              ⊞ {t("Box grid")}
            </button>
            {QUICK_SHAPES.map((shape) => (
              <button
                key={shape.label}
                type="button"
                onClick={() =>
                  setManualImageUrls((prev) =>
                    prev.length < 10 ? [...prev, svgDataUrl(shape.svg)] : prev,
                  )
                }
                className="rounded-lg border border-border bg-white px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-surface hover:text-foreground"
              >
                + {t(shape.label)}
              </button>
            ))}
            {manualImageUrls.map((url, imgIdx) => (
              <div
                key={imgIdx}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-white p-1"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt="" className="h-7 w-auto object-contain" />
                <button
                  type="button"
                  onClick={() =>
                    setManualImageUrls((prev) => prev.filter((_, i) => i !== imgIdx))
                  }
                  className="rounded-full p-0.5 text-muted-foreground hover:bg-surface hover:text-foreground"
                  aria-label={t("Remove image")}
                >
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
          {manualVerticalMath ? (
            <VerticalMathInputs
              value={manualVerticalMath}
              onChange={setManualVerticalMath}
            />
          ) : null}
          {manualWritingGrid ? (
            <WritingGridInputs
              value={manualWritingGrid}
              onChange={setManualWritingGrid}
            />
          ) : null}
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-muted-foreground">
              {t("Marks per item")}
            </span>
            <Input
              type="number"
              inputMode="decimal"
              min={0.5}
              max={100}
              step={0.5}
              value={perItemMarks}
              onChange={(event) => setPerItemMarks(event.target.value)}
              className="h-9 tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-muted-foreground">
              {t("Answer any")}
            </span>
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={Math.max(1, selectedCandidates.length)}
              placeholder={String(selectedCandidates.length)}
              value={choose}
              onChange={(event) => setChoose(event.target.value)}
              className="h-9 tabular-nums"
            />
          </label>
          <div className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-muted-foreground">
              {t("Marks")}
            </span>
            <span className="flex h-9 items-center rounded-full bg-surface px-3 font-medium tabular-nums">
              {formula}
            </span>
          </div>
        </div>

        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-muted-foreground">
            {t("Instruction")}
          </span>
          <Input
            value={instruction}
            maxLength={400}
            placeholder={bengali ? kind.instructionBn : kind.instruction}
            onChange={(event) => setInstruction(event.target.value)}
          />
        </label>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">
            {t("Layout")}
          </span>
          <div className="flex gap-1.5">
            {(["block", "inline"] as const).map((value) => (
              <Button
                key={value}
                type="button"
                size="sm"
                variant={layout === value ? "default" : "outline"}
                onClick={() => setLayout(value)}
              >
                {value === "block" ? t("Block / Flex") : t("Inline")}
              </Button>
            ))}
          </div>
          <span className="text-[11px] text-muted-foreground">
            {t("Inline prints the items as one comma-separated line.")}
          </span>
        </div>

        {blocked ? (
          <p className="flex items-center gap-1.5 text-xs text-warning">
            <AlertTriangle className="size-3.5 shrink-0" />
            {t("This paper has reached the {count}-question limit.", {
              count: MAX_PAPER_ITEMS,
            })}
          </p>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={applying}
          >
            {t("Cancel")}
          </Button>
          <Button
            type="button"
            variant="brand"
            onClick={() => void apply()}
            disabled={applying || selectedCandidates.length === 0}
          >
            {applying ? <Loader2 className="animate-spin" /> : null}
            {applying ? t("Saving…") : t("Save section")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
