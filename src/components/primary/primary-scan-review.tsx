"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  FilePlus2,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PrimaryPaperDialog } from "@/components/primary/primary-paper-dialog";
import {
  parseInlineToVerticalMath,
  VerticalMathInputs,
} from "@/components/questions/vertical-math";
import { WritingGridInputs } from "@/components/questions/writing-grid";
import { useT } from "@/i18n/client";
import {
  formatVerticalMathPrompt,
  type GroupItem,
  type VerticalMath as VerticalMathData,
  type WritingGrid,
} from "@/lib/group-kinds";
import type {
  PrimaryScanKind,
  PrimaryScanSectionDraft,
} from "@/lib/ai/primary-scan";
import {
  commitPrimaryScan,
  type PrimaryScanCommitResult,
  type PrimaryScanPaperResult,
  type PrimaryScanSectionInput,
  type PrimaryScanSectionResult,
} from "@/lib/primary-scan-actions";

type Row = {
  key: number;
  prompt: string;
  answer: string;
  verticalMath: VerticalMathData | null;
  writingGrid: WritingGrid | null;
  options: string[];
  correctIndex: number | null;
  chapterId: string;
  checked: boolean;
};

type Draft = {
  key: string;
  kind: string;
  rows: Row[];
};

type Chapter = { id: string; title: string; titleBn: string | null };

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;

function rowFromItem(item: GroupItem, key: number): Row {
  return {
    key,
    prompt: item.prompt,
    answer: item.answer ?? "",
    verticalMath: item.verticalMath
      ? {
          numbers: [...item.verticalMath.numbers],
          operator: item.verticalMath.operator,
        }
      : null,
    writingGrid: item.writingGrid
      ? { ...item.writingGrid, cells: [...item.writingGrid.cells] }
      : null,
    options: item.options ? [...item.options] : [],
    correctIndex: item.correctIndex ?? null,
    chapterId: item.chapterId ?? "",
    checked: true,
  };
}

function buildDrafts(
  sections: PrimaryScanSectionDraft[],
  allowedKinds: PrimaryScanKind[],
): Draft[] {
  const known = new Set(allowedKinds.map((kind) => kind.key));
  let nextKey = 0;
  const drafts: Draft[] = [];

  for (const section of sections) {
    const kind = known.has(section.groupKind) ? section.groupKind : "";
    const target =
      drafts.find((draft) => draft.kind === kind && kind !== "") ??
      (kind === "" ? drafts.find((draft) => draft.kind === "") : undefined);
    const draft: Draft =
      target ??
      ({
        key: `section-${drafts.length}`,
        kind,
        rows: [],
      } satisfies Draft);
    if (!target) drafts.push(draft);
    for (const item of section.items) {
      draft.rows.push(rowFromItem(item, nextKey++));
    }
  }

  return drafts.filter((draft) => draft.rows.length > 0);
}

export function PrimaryScanReview({
  jobId,
  sections,
  allowedKinds,
  chapters,
  committedSections,
  alreadyCommitted,
  commit = commitPrimaryScan,
  showPaper = true,
  savedHref = "/add?tab=primary",
  savedLabel,
  anotherHref = "/add?tab=scan&mode=primary",
  anotherLabel,
  directPaper,
}: {
  jobId: string;
  sections: PrimaryScanSectionDraft[];
  allowedKinds: PrimaryScanKind[];
  chapters: Chapter[];
  committedSections: string[];
  alreadyCommitted: boolean;
  /** Where the reviewed items are saved; a scan or a curriculum run. */
  commit?: (input: {
    jobId: string;
    sections: PrimaryScanSectionInput[];
  }) => Promise<PrimaryScanCommitResult>;
  /** A generated run has no paper to add to. */
  showPaper?: boolean;
  savedHref?: string;
  savedLabel?: string;
  anotherHref?: string;
  anotherLabel?: string;
  /** When opened inside Paper Builder ("Scan to Add"), adds directly to that paper. */
  directPaper?: {
    paperId: string;
    paperTitle: string;
    onAddToPaper: (input: {
      sections: PrimaryScanSectionInput[];
      saveToBank: boolean;
    }) => Promise<{ ok: true; added: number } | { ok: false; error: string }>;
  };
}) {
  const t = useT();
  const router = useRouter();
  const [drafts, setDrafts] = React.useState<Draft[]>(() =>
    buildDrafts(sections, allowedKinds),
  );
  const [locked, setLocked] = React.useState<Set<string>>(
    () => new Set(committedSections),
  );
  const [saving, setSaving] = React.useState(false);
  const [results, setResults] = React.useState<PrimaryScanSectionResult[]>([]);
  const [added, setAdded] = React.useState(0);
  const [done, setDone] = React.useState(alreadyCommitted);
  const [paperOpen, setPaperOpen] = React.useState(false);
  const [paperSections, setPaperSections] = React.useState<
    PrimaryScanSectionInput[]
  >([]);
  const [saveToBank, setSaveToBank] = React.useState(true);
  const nextKey = React.useRef(sections.reduce((sum, s) => sum + s.items.length, 0));

  const kindFor = React.useCallback(
    (key: string) => allowedKinds.find((kind) => kind.key === key) ?? null,
    [allowedKinds],
  );

  const totalItems = drafts.reduce(
    (sum, draft) => sum + draft.rows.filter((row) => row.prompt.trim()).length,
    0,
  );
  const unsaved = drafts.some(
    (draft) =>
      draft.kind &&
      !locked.has(draft.kind) &&
      draft.rows.some((row) => row.checked && row.prompt.trim()),
  );
  const unplaced = drafts
    .filter((draft) => !draft.kind)
    .flatMap((draft) => draft.rows)
    .filter((row) => row.prompt.trim() && row.checked).length;
  const unmarked = drafts.reduce(
    (sum, draft) => {
      const shape = kindFor(draft.kind)?.shape ?? "pair";
      if (shape !== "mcq") return sum;
      return (
        sum +
        draft.rows.filter(
          (row) =>
            row.prompt.trim() &&
            row.checked &&
            row.options.filter((option) => option.trim()).length >= MIN_OPTIONS &&
            row.correctIndex === null,
        ).length
      );
    },
    0,
  );

  function patchRow(sectionKey: string, rowKey: number, patch: Partial<Row>) {
    setDrafts((prev) =>
      prev.map((draft) =>
        draft.key === sectionKey
          ? {
              ...draft,
              rows: draft.rows.map((row) =>
                row.key === rowKey ? { ...row, ...patch } : row,
              ),
            }
          : draft,
      ),
    );
  }

  function removeRow(sectionKey: string, rowKey: number) {
    setDrafts((prev) =>
      prev.map((draft) =>
        draft.key === sectionKey
          ? { ...draft, rows: draft.rows.filter((row) => row.key !== rowKey) }
          : draft,
      ),
    );
  }

  function addRow(sectionKey: string) {
    setDrafts((prev) =>
      prev.map((draft) =>
        draft.key === sectionKey
          ? {
              ...draft,
              rows: [
                ...draft.rows,
                {
                  key: nextKey.current++,
                  prompt: "",
                  answer: "",
                  verticalMath: null,
                  writingGrid: null,
                  options:
                    kindFor(draft.kind)?.shape === "mcq"
                      ? ["", "", "", ""]
                      : [],
                  correctIndex: null,
                  chapterId: "",
                  checked: true,
                },
              ],
            }
          : draft,
      ),
    );
  }

  function moveTo(rowKey: number, kind: string) {
    setDrafts((prev) => {
      const source = prev.find((draft) =>
        draft.rows.some((row) => row.key === rowKey),
      );
      if (!source || source.kind === kind) return prev;
      const row = source.rows.find((entry) => entry.key === rowKey);
      if (!row) return prev;

      let next = prev.map((draft) =>
        draft.key === source.key
          ? { ...draft, rows: draft.rows.filter((entry) => entry.key !== rowKey) }
          : draft,
      );
      const existing = next.find((draft) => draft.kind === kind);
      if (existing) {
        next = next.map((draft) =>
          draft.key === existing.key
            ? {
                ...draft,
                rows: [...draft.rows, row],
              }
            : draft,
        );
      } else {
        next.push({
          key: `section-${next.length}-${kind}`,
          kind,
          rows: [row],
        });
      }
      return next.filter((draft) => draft.rows.length > 0);
    });
  }

  function setCorrect(sectionKey: string, rowKey: number, index: number | null) {
    patchRow(sectionKey, rowKey, { correctIndex: index });
  }

  function updateOption(
    sectionKey: string,
    rowKey: number,
    index: number,
    value: string,
  ) {
    const draft = drafts.find((entry) => entry.key === sectionKey);
    const row = draft?.rows.find((entry) => entry.key === rowKey);
    if (!row) return;
    patchRow(sectionKey, rowKey, {
      options: row.options.map((option, position) =>
        position === index ? value : option,
      ),
    });
  }

  function addOption(sectionKey: string, rowKey: number) {
    const draft = drafts.find((entry) => entry.key === sectionKey);
    const row = draft?.rows.find((entry) => entry.key === rowKey);
    if (!row || row.options.length >= MAX_OPTIONS) return;
    patchRow(sectionKey, rowKey, { options: [...row.options, ""] });
  }

  function removeOption(sectionKey: string, rowKey: number, index: number) {
    const draft = drafts.find((entry) => entry.key === sectionKey);
    const row = draft?.rows.find((entry) => entry.key === rowKey);
    if (!row || row.options.length <= MIN_OPTIONS) return;
    const options = row.options.filter((_option, position) => position !== index);
    const correctIndex =
      row.correctIndex === null
        ? null
        : index < row.correctIndex
          ? row.correctIndex - 1
          : index === row.correctIndex
            ? null
            : row.correctIndex;
    patchRow(sectionKey, rowKey, {
      options,
      correctIndex:
        correctIndex === null
          ? null
          : Math.min(correctIndex, options.length - 1),
    });
  }

  function buildPayload(
    source: Draft[],
  ):
    | { ok: true; sections: PrimaryScanSectionInput[] }
    | { ok: false; error: string } {
    const payload: PrimaryScanSectionInput[] = [];

    for (const draft of source) {
      const shape = kindFor(draft.kind)?.shape ?? "pair";
      const rows = draft.rows.filter((row) => row.checked && row.prompt.trim());
      const items: GroupItem[] = [];
      for (const row of rows) {
        const chapter = row.chapterId ? { chapterId: row.chapterId } : {};
        if (shape === "mcq") {
          const options = row.options
            .map((option) => option.trim())
            .filter(Boolean);
          if (options.length === 0) {
            items.push({
              prompt: row.prompt.trim(),
              ...chapter,
              ...(row.answer.trim() ? { answer: row.answer.trim() } : {}),
            });
            continue;
          }
          if (options.length < MIN_OPTIONS) {
            return {
              ok: false,
              error: t("Each multiple-choice item needs at least two options."),
            };
          }
          const marked =
            row.correctIndex === null
              ? null
              : (row.options[row.correctIndex] ?? "").trim();
          const found = marked ? options.indexOf(marked) : -1;
          items.push({
            prompt: row.prompt.trim(),
            options,
            ...chapter,
            ...(found >= 0
              ? { correctIndex: found, answer: options[found] }
              : {}),
          });
          continue;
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
        items.push({
          prompt:
            row.prompt.trim() ||
            (cleanVm ? formatVerticalMathPrompt(cleanVm) : ""),
          ...chapter,
          ...(cleanVm ? { verticalMath: cleanVm } : {}),
          ...(row.writingGrid && row.writingGrid.cells.length > 0
            ? { writingGrid: row.writingGrid }
            : {}),
          ...(row.answer.trim() ? { answer: row.answer.trim() } : {}),
        });
      }
      if (items.length > 0) {
        payload.push({
          groupKind: draft.kind,
          items,
        });
      }
    }

    if (payload.length === 0) {
      return { ok: false, error: t("Add at least one item before saving.") };
    }
    return { ok: true, sections: payload };
  }

  function openPaper() {
    if (unplaced > 0) {
      toast.error(t("Place every item in a section before adding it."));
      return;
    }
    const built = buildPayload(drafts.filter((draft) => draft.kind));
    if (!built.ok) {
      toast.error(built.error);
      return;
    }
    setPaperSections(built.sections);
    setPaperOpen(true);
  }

  async function addDirectToPaper() {
    if (!directPaper) return;
    if (unplaced > 0) {
      toast.error(t("Place every item in a section before adding it."));
      return;
    }
    const built = buildPayload(drafts.filter((draft) => draft.kind));
    if (!built.ok) {
      toast.error(built.error);
      return;
    }
    setSaving(true);
    try {
      const res = await directPaper.onAddToPaper({
        sections: built.sections,
        saveToBank,
      });
      if (!res.ok) {
        toast.error(res.error);
      }
    } finally {
      setSaving(false);
    }
  }

  function paperDone(result: PrimaryScanPaperResult) {
    setPaperOpen(false);
    if (result.savedToBank) {
      const kinds = result.sections
        .filter((section) => !section.error)
        .map((section) => section.groupKind);
      setLocked((prev) => new Set([...prev, ...kinds]));
    }
    if (result.added > 0) {
      toast.success(
        t("{count} items added to {title}.", {
          count: result.added,
          title: result.title ?? "",
        }),
      );
    }
  }

  async function submit() {
    if (done) return;
    const placed = drafts.filter((draft) => draft.kind && !locked.has(draft.kind));
    if (unplaced > 0) {
      toast.error(t("Place every item in a section before adding it."));
      return;
    }

    const built = buildPayload(placed);
    if (!built.ok) {
      toast.error(built.error);
      return;
    }
    const payload = built.sections;

    setSaving(true);
    try {
      const result = await commit({ jobId, sections: payload });
      setResults(result.sections);

      const savedKinds = result.sections
        .filter((section) => !section.error)
        .map((section) => section.groupKind);
      if (savedKinds.length > 0) {
        setLocked((prev) => new Set([...prev, ...savedKinds]));
      }
      const totalAdded = result.sections.reduce(
        (sum, section) => sum + section.added,
        0,
      );
      setAdded((prev) => prev + totalAdded);

      if (result.ok && result.committed) {
        setDone(true);
        toast.success(
          t("{count} items added to your Primary sections.", {
            count: totalAdded,
          }),
        );
        router.refresh();
      } else {
        toast.error(result.error ?? t("Some sections could not be saved."));
        router.refresh();
      }
    } catch {
      toast.error(t("Could not reach the server."));
    } finally {
      setSaving(false);
    }
  }

  if (done) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2 rounded-2xl bg-[#e8f2e2] px-4 py-3 text-sm text-[#1d4a00]">
          <CheckCircle2 className="size-4 shrink-0" />
          {t("{count} items added to your Primary sections.", {
            count: added || totalItems,
          })}
        </div>
        <div className="flex flex-wrap gap-3">
          <Button asChild variant="brand">
            <Link href={savedHref}>
              {savedLabel ?? t("Open Primary sections")}
            </Link>
          </Button>
          {showPaper ? (
            <Button type="button" variant="outline" onClick={openPaper}>
              <FilePlus2 />
              {t("Add to paper")}
            </Button>
          ) : null}
          {anotherHref ? (
            <Button asChild variant="outline">
              <Link href={anotherHref}>
                {anotherLabel ?? t("Scan another primary paper")}
              </Link>
            </Button>
          ) : null}
        </div>

        {showPaper ? (
          <PrimaryPaperDialog
            open={paperOpen}
            jobId={jobId}
            sections={paperSections}
            onClose={() => setPaperOpen(false)}
            onDone={paperDone}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {totalItems === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          {t("No items were found in this paper.")}
        </div>
      ) : null}

      {unplaced > 0 ? (
        <div className="flex items-start gap-2 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          {t(
            "Some items could not be matched to a section type. Choose where each one belongs before adding them.",
          )}
        </div>
      ) : null}

      {unmarked > 0 ? (
        <div className="flex items-start gap-2 rounded-2xl bg-surface px-4 py-3 text-sm text-muted-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          {t.plural(unmarked, {
            one: "{count} multiple-choice item has no marked answer. You can mark it now, or add it unmarked and fill it in later.",
            other:
              "{count} multiple-choice items have no marked answer. You can mark them now, or add them unmarked and fill them in later.",
          })}
        </div>
      ) : null}

      {drafts.map((draft) => {
        const kind = kindFor(draft.kind);
        const shape = kind?.shape ?? "pair";
        const isMcq = shape === "mcq";
        const lockedSection = draft.kind ? locked.has(draft.kind) : false;
        const result = results.find(
          (entry) => entry.groupKind === draft.kind,
        );

        return (
          <section
            key={draft.key}
            className="flex flex-col gap-3 rounded-3xl border border-border/60 p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bengali text-sm font-semibold">
                    {draft.kind ? kind?.labelBn || kind?.label : t("Unplaced items")}
                  </span>
                  {draft.kind ? (
                    <span className="text-xs text-muted-foreground">
                      {kind?.label}
                    </span>
                  ) : null}
                  <Badge variant={lockedSection ? "success" : "muted"}>
                    {t("{count} items", {
                      count: draft.rows.filter((row) => row.prompt.trim()).length,
                    })}
                  </Badge>
                  {result && !result.error ? (
                    <span className="text-xs text-muted-foreground">
                      {t("{count} added", { count: result.added })}
                      {result.skipped > 0
                        ? ` · ${t("{count} skipped", { count: result.skipped })}`
                        : ""}
                    </span>
                  ) : null}
                </div>
                {result?.error ? (
                  <p className="text-xs text-destructive">{t.text(result.error)}</p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!lockedSection ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => addRow(draft.key)}
                  >
                    <Plus />
                    {t("Add item")}
                  </Button>
                ) : (
                  <Badge variant="success">{t("Added")}</Badge>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-3">
              {draft.rows.map((row) => (
                <div
                  key={row.key}
                  className="flex flex-col gap-2 rounded-2xl bg-surface/60 p-3"
                >
                  <div className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      aria-label={t("Include this item")}
                      className="mt-2 size-4 shrink-0 accent-foreground"
                      checked={row.checked}
                      disabled={lockedSection}
                      onChange={(event) =>
                        patchRow(draft.key, row.key, {
                          checked: event.target.checked,
                        })
                      }
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row">
                      <Input
                        value={row.prompt}
                        disabled={lockedSection}
                        placeholder={t("Question or prompt")}
                        className="flex-[2]"
                        onChange={(event) =>
                          patchRow(draft.key, row.key, {
                            prompt: event.target.value,
                          })
                        }
                      />
                      {!isMcq && shape !== "topic" ? (
                        <Input
                          value={row.answer}
                          disabled={lockedSection}
                          placeholder={
                            shape === "matching"
                              ? t("Right column match")
                              : shape === "table"
                                ? t("Answer / value")
                                : t("Answer (if printed)")
                          }
                          className="flex-1"
                          onChange={(event) =>
                            patchRow(draft.key, row.key, {
                              answer: event.target.value,
                            })
                          }
                        />
                      ) : null}
                    </div>
                    {!draft.kind && !lockedSection ? (
                      <select
                        aria-label={t("Move to")}
                        value=""
                        onChange={(event) => {
                          if (event.target.value) {
                            moveTo(row.key, event.target.value);
                          }
                        }}
                        className="rounded-xl border border-border bg-surface px-2 py-1.5 text-xs"
                      >
                        <option value="">{t("Move to…")}</option>
                        {allowedKinds.map((option) => (
                          <option key={option.key} value={option.key}>
                            {option.labelBn || option.label}
                          </option>
                        ))}
                      </select>
                    ) : null}
                    {!lockedSection ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t("Remove item")}
                        onClick={() => removeRow(draft.key, row.key)}
                      >
                        <Trash2 />
                      </Button>
                    ) : null}
                  </div>

                  {!lockedSection && !isMcq ? (
                    <div className="flex flex-wrap items-center gap-1.5 ps-6 text-xs">
                      <button
                        type="button"
                        onClick={() =>
                          patchRow(draft.key, row.key, {
                            prompt: `${row.prompt}${row.prompt && !row.prompt.endsWith(" ") ? " " : ""}□ `,
                          })
                        }
                        className="rounded-lg border border-border bg-white px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-surface hover:text-foreground"
                      >
                        + □ {t("Blank box")}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          patchRow(draft.key, row.key, {
                            verticalMath: row.verticalMath
                              ? null
                              : parseInlineToVerticalMath(row.prompt),
                          })
                        }
                        className={`rounded-lg border px-2 py-0.5 text-[11px] font-medium ${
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
                          patchRow(draft.key, row.key, {
                            writingGrid: row.writingGrid
                              ? null
                              : {
                                  columns: 8,
                                  cells: Array.from({ length: 16 }, () => ""),
                                },
                          })
                        }
                        className={`rounded-lg border px-2 py-0.5 text-[11px] font-medium ${
                          row.writingGrid
                            ? "border-brand bg-brand/10 text-brand"
                            : "border-border bg-white text-muted-foreground hover:bg-surface hover:text-foreground"
                        }`}
                      >
                        ⊞ {t("Box grid")}
                      </button>
                    </div>
                  ) : null}

                  {row.verticalMath ? (
                    <div className="ps-6">
                      <VerticalMathInputs
                        value={row.verticalMath}
                        onChange={(next) =>
                          patchRow(draft.key, row.key, {
                            verticalMath: next,
                            prompt: formatVerticalMathPrompt(next),
                          })
                        }
                      />
                    </div>
                  ) : null}

                  {row.writingGrid ? (
                    <div className="ps-6">
                      <WritingGridInputs
                        value={row.writingGrid}
                        onChange={(next) =>
                          patchRow(draft.key, row.key, { writingGrid: next })
                        }
                      />
                    </div>
                  ) : null}

                  {chapters.length > 0 && !lockedSection ? (
                    <label className="flex flex-wrap items-center gap-2 ps-6 text-xs text-muted-foreground">
                      {t("Chapter")}
                      <select
                        aria-label={t("Chapter")}
                        value={row.chapterId}
                        onChange={(event) =>
                          patchRow(draft.key, row.key, {
                            chapterId: event.target.value,
                          })
                        }
                        className="rounded-xl border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
                      >
                        <option value="">{t("All chapters")}</option>
                        {chapters.map((chapter) => (
                          <option key={chapter.id} value={chapter.id}>
                            {chapter.titleBn || chapter.title}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}

                  {isMcq ? (
                    <div className="flex flex-col gap-1.5 ps-6">
                      {row.options.map((option, index) => (
                        <div key={index} className="flex items-center gap-2">
                          <input
                            type="radio"
                            name={`correct-${row.key}`}
                            className="size-4 shrink-0 accent-foreground"
                            checked={row.correctIndex === index}
                            disabled={lockedSection}
                            onChange={() =>
                              setCorrect(draft.key, row.key, index)
                            }
                          />
                          <Input
                            value={option}
                            disabled={lockedSection}
                            placeholder={t("Option {letter}", {
                              letter: "ABCD"[index] ?? String(index + 1),
                            })}
                            className="h-8"
                            onChange={(event) =>
                              updateOption(
                                draft.key,
                                row.key,
                                index,
                                event.target.value,
                              )
                            }
                          />
                          {row.options.length > MIN_OPTIONS && !lockedSection ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={t("Remove option")}
                              onClick={() =>
                                removeOption(draft.key, row.key, index)
                              }
                            >
                              <Trash2 />
                            </Button>
                          ) : null}
                        </div>
                      ))}
                      <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        <input
                          type="radio"
                          name={`correct-${row.key}`}
                          className="size-4 shrink-0 accent-foreground"
                          checked={row.correctIndex === null}
                          disabled={lockedSection}
                          onChange={() => setCorrect(draft.key, row.key, null)}
                        />
                        {t("No answer marked (optional)")}
                      </label>
                      {row.options.length < MAX_OPTIONS && !lockedSection ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="self-start"
                          onClick={() => addOption(draft.key, row.key)}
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
          </section>
        );
      })}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-border/60 p-4">
        <div className="flex flex-col gap-1">
          <p className="text-sm text-muted-foreground">
            {t("Only ticked items are added. You can edit everything again in Primary sections.")}
          </p>
          {chapters.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              {t(
                "Each item can have its own chapter. Leave it on All chapters when you are unsure.",
              )}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {directPaper ? (
            <>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={saveToBank}
                  onChange={(e) => setSaveToBank(e.target.checked)}
                  className="size-4 accent-brand"
                />
                <span>{t("Also save to Primary sections")}</span>
              </label>
              <Button
                type="button"
                variant="brand"
                disabled={saving || totalItems === 0}
                onClick={addDirectToPaper}
              >
                {saving ? <Loader2 className="animate-spin" /> : <FilePlus2 />}
                {saving
                  ? t("Adding…")
                  : t.plural(totalItems, {
                      one: "Add {count} item to this paper",
                      other: "Add {count} items to this paper",
                    })}
              </Button>
            </>
          ) : (
            <>
              {showPaper ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving || totalItems === 0}
                  onClick={openPaper}
                >
                  <FilePlus2 />
                  {t("Add to paper")}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="brand"
                disabled={saving || totalItems === 0 || !unsaved}
                onClick={submit}
              >
                {saving ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
                {saving
                  ? t("Adding…")
                  : t.plural(
                      drafts.reduce(
                        (sum, draft) =>
                          sum +
                          draft.rows.filter(
                            (row) => row.prompt.trim() && row.checked,
                          ).length,
                        0,
                      ),
                      {
                        one: "Add {count} item to Primary sections",
                        other: "Add {count} items to Primary sections",
                      },
                    )}
              </Button>
            </>
          )}
        </div>
      </div>

      <PrimaryPaperDialog
        open={paperOpen}
        jobId={jobId}
        sections={paperSections}
        onClose={() => setPaperOpen(false)}
        onDone={paperDone}
      />
    </div>
  );
}
