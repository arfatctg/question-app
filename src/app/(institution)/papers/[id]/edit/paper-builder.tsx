"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { PaperType } from "@prisma/client";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  GripVertical,
  History,
  Loader2,
  Pencil,
  Plus,
  Printer,
  Save,
  Shuffle,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useLocale, useT } from "@/i18n/client";
import { PAPER_TYPE_LABEL } from "@/lib/exam-status";
import {
  groupKindDef,
  isPrimaryLevel,
  sectionInstruction,
  sectionMarks,
  type GroupKindDef,
  type GroupPayload,
  type SectionTypeOption,
} from "@/lib/group-kinds";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import {
  isGroupPayload,
  normalizeForCompare,
  QUESTION_LANGUAGES,
  payloadExcerpt,
  stripHtml,
  validateQuestionDraft,
} from "@/lib/questions";
import { autosavePaper, finalizePaper } from "@/lib/paper-actions";
import { DeletePaperDialog } from "../../delete-paper-dialog";
import type {
  PaperBuilderItem,
  PaperItemEdit,
  PaperQuestionSearchItem,
  PaperQuestionSnapshot,
  PaperVersionMeta,
} from "@/lib/paper-types";
import {
  clampItemMarks,
  findDuplicateQuestionIds,
  MAX_PAPER_ITEMS,
} from "@/lib/paper-utils";
import { cn } from "@/lib/utils";
import type { GroupPool } from "@/lib/group-queries";
import { BuilderSearch } from "./builder-search";
import { CopyFromSetDialog, type CopySource } from "./copy-from-set-dialog";
import { FinalizeDialog } from "./finalize-dialog";
import { PaperGroupPicker, type GroupPickerSaved } from "./paper-group-picker";
import { PreviewDialog } from "./preview-dialog";
import { QuestionModal } from "./question-modal";
import { VersionsDialog } from "./versions-dialog";

export type BuilderPaper = {
  id: string;
  title: string;
  paperType: PaperType;
  status: "DRAFT" | "IN_PROGRESS" | "COMPLETE" | "FINALIZED";
  statusLabel: string;
  className: string;
  subjectName: string;
  setName: string;
  setNameBn: string;
  examId: string | null;
  examName: string | null;
  durationMin: number | null;
  instructions: string;
  targetCount: number | null;
  targetMarks: number | null;
};

type ModalQuestion = {
  snapshot: PaperQuestionSnapshot;
  inPaper: boolean;
  marks: number;
};

function snapshotFromSearch(item: PaperQuestionSearchItem): PaperQuestionSnapshot {
  return {
    questionId: item.id,
    type: item.type,
    language: item.language,
    marks: item.marks,
    payload: item.payload,
    fingerprint: item.fingerprint,
    source: item.source,
    version: item.version,
    classId: item.classId,
    subjectId: item.subjectId,
    classSubjectId: item.classSubjectId,
    chapterId: item.chapterId,
    lessonId: item.lessonId,
    institutionId: item.institutionId,
    createdById: item.createdById,
    capturedAt: new Date().toISOString(),
  };
}

function languageLabel(value: PaperQuestionSnapshot["language"]) {
  return QUESTION_LANGUAGES.find((entry) => entry.value === value)?.label ?? value;
}

/** The right-hand formula a section prints, e.g. ১×১০=১০. */
function sectionFormula(payload: GroupPayload, bengali: boolean) {
  const count = payload.choose ?? payload.items.length;
  const number = (value: number) =>
    bengali ? toBengaliDigits(value) : String(value);
  return `${number(payload.perItemMarks)}×${number(count)}=${number(sectionMarks(payload))}`;
}

function defaultSectionMarks(perItemMarks: number, choose: number, bengali: boolean) {
  const number = (value: number) =>
    bengali ? toBengaliDigits(value) : String(value);
  const total = Math.round(perItemMarks * choose * 2) / 2;
  return `${number(perItemMarks)}×${number(choose)}=${number(total)}`;
}

/** A saved section prints with the labels it was saved with, not today's type row. */
function payloadLabel(
  payload: GroupPayload,
  type: GroupKindDef | null | undefined,
) {
  const def = type ?? groupKindDef(payload.groupKind);
  const label = payload.label?.trim() || def?.label || payload.groupKind;
  return {
    label,
    labelBn:
      payload.labelBn?.trim() || def?.labelBn || label,
  };
}

/**
 * A section type as the picker needs it. Saved sections keep working after
 * their type is disabled or remapped, because the payload carries the metadata.
 */
function sectionOptionFor(
  payload: GroupPayload,
  sectionTypes: SectionTypeOption[],
): SectionTypeOption | null {
  const known = sectionTypes.find((entry) => entry.key === payload.groupKind);
  if (known) return known;
  const def = groupKindDef(payload.groupKind);
  const shape = payload.shape ?? def?.shape;
  if (!shape) return null;
  const labels = payloadLabel(payload, def);
  return {
    id: payload.groupKind,
    key: payload.groupKind,
    label: labels.label,
    labelBn: labels.labelBn,
    instruction: payload.defaultInstruction?.trim() || def?.instruction || "",
    instructionBn:
      payload.defaultInstructionBn?.trim() || def?.instructionBn || "",
    shape,
    perItemMarks: payload.perItemMarks || def?.perItemMarks || 1,
    defaultChoose: payload.choose ?? def?.defaultChoose ?? 1,
    targets: [],
    classLevels: [],
    order: 0,
    isActive: true,
  };
}

export function PaperBuilder({
  paper,
  initialItems,
  liveQuestionIds,
  classLevel,
  sectionTypes,
  groupPool,
  canGenerate,
  versions,
  chapters,
  finalizedSets,
  canEdit,
  canFinalize,
  canDelete,
  canAddQuestions,
  canFork,
  questionScope,
  userId,
  institutionId,
}: {
  paper: BuilderPaper;
  initialItems: PaperBuilderItem[];
  liveQuestionIds: string[];
  classLevel: number | null;
  sectionTypes: SectionTypeOption[];
  groupPool: GroupPool;
  canGenerate: boolean;
  versions: PaperVersionMeta[];
  chapters: { id: string; title: string; titleBn: string | null }[];
  finalizedSets: CopySource[];
  canEdit: boolean;
  canFinalize: boolean;
  canDelete: boolean;
  canAddQuestions: boolean;
  canFork: boolean;
  questionScope: "ALL" | "OWN" | "ASSIGNED" | null;
  userId: string;
  institutionId: string;
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const timeFormat = React.useMemo(
    () =>
      new Intl.DateTimeFormat(locale === "bn" ? "bn-BD-u-nu-latn" : "en-GB", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    [locale],
  );
  const [status, setStatus] = React.useState(paper.status);
  const readOnly = status === "FINALIZED";
  const editable = canEdit && !readOnly;

  const [title, setTitle] = React.useState(paper.title);
  const [setName, setSetName] = React.useState(paper.setName);
  const [setNameBn, setSetNameBn] = React.useState(paper.setNameBn);
  const [copyOpen, setCopyOpen] = React.useState(false);
  const [instructions, setInstructions] = React.useState(paper.instructions);
  const [duration, setDuration] = React.useState(
    paper.durationMin != null ? String(paper.durationMin) : "",
  );
  const [items, setItems] = React.useState<PaperBuilderItem[]>(initialItems);
  const [liveIds, setLiveIds] = React.useState(() => new Set(liveQuestionIds));
  const [modal, setModal] = React.useState<ModalQuestion | null>(null);
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [versionsOpen, setVersionsOpen] = React.useState(false);
  const [finalizeOpen, setFinalizeOpen] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);
  const [saveState, setSaveState] = React.useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [savedAt, setSavedAt] = React.useState<string | null>(null);
  const [saveError, setSaveError] = React.useState<string | null>(null);

  const payload = React.useMemo(() => {
    const parsedDuration = Number.parseFloat(duration);
    return {
      title: title.trim(),
      setName: setName.trim(),
      setNameBn: setNameBn.trim(),
      instructions: instructions.trim(),
      durationMin:
        Number.isFinite(parsedDuration) && parsedDuration > 0
          ? Math.round(parsedDuration)
          : null,
      items: items.map((item) => ({
        questionId: item.questionId,
        marks: item.marks,
        ...(item.edit ? { edit: item.edit } : {}),
      })),
    };
  }, [title, setName, setNameBn, instructions, duration, items]);
  const signature = React.useMemo(() => JSON.stringify(payload), [payload]);

  const payloadRef = React.useRef(payload);
  payloadRef.current = payload;
  const signatureRef = React.useRef(signature);
  signatureRef.current = signature;
  const savedSignatureRef = React.useRef(signature);
  const savingRef = React.useRef(false);
  const pendingRef = React.useRef(false);
  const activeSaveRef = React.useRef<Promise<boolean> | null>(null);

  const runSave = React.useCallback(async (): Promise<boolean> => {
    if (!editable) return false;
    if (savingRef.current) {
      pendingRef.current = true;
      return activeSaveRef.current ?? false;
    }
    const targetSignature = signatureRef.current;
    savingRef.current = true;
    setSaveState("saving");
    const promise = (async () => {
      try {
        const result = await autosavePaper(paper.id, payloadRef.current);
        if (!result.ok) {
          setSaveError(result.error);
          setSaveState("error");
          return false;
        }
        savedSignatureRef.current = targetSignature;
        setSavedAt(result.savedAt);
        setSaveError(null);
        setSaveState("saved");
        if (signatureRef.current === targetSignature) setDirty(false);
        else pendingRef.current = true;
        return true;
      } catch {
        setSaveError(
          t("Could not reach the server. Your changes are still here."),
        );
        setSaveState("error");
        return false;
      } finally {
        savingRef.current = false;
        activeSaveRef.current = null;
        if (pendingRef.current) {
          pendingRef.current = false;
          void runSave();
        }
      }
    })();
    activeSaveRef.current = promise;
    return promise;
  }, [editable, paper.id, t]);

  React.useEffect(() => {
    if (!editable) return;
    if (signature === savedSignatureRef.current) {
      setDirty(false);
      return;
    }
    setDirty(true);
    const timer = window.setTimeout(() => {
      void runSave();
    }, 900);
    return () => window.clearTimeout(timer);
  }, [signature, editable, runSave]);

  const flush = React.useCallback(async () => {
    if (!editable) return true;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const active = activeSaveRef.current;
      if (active) {
        await active;
        continue;
      }
      if (signatureRef.current === savedSignatureRef.current) return true;
      const ok = await runSave();
      if (!ok) return false;
    }
    return signatureRef.current === savedSignatureRef.current;
  }, [editable, runSave]);

  React.useEffect(() => {
    if (!dirty && saveState !== "saving") return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty, saveState]);

  const duplicateIds = React.useMemo(() => findDuplicateQuestionIds(items), [items]);
  const totalMarks = React.useMemo(
    () => items.reduce((sum, item) => sum + item.marks, 0),
    [items],
  );
  const addedIds = React.useMemo(
    () => new Set(items.map((item) => item.questionId)),
    [items],
  );
  const limitReached = items.length >= MAX_PAPER_ITEMS;

  const bengali = locale === "bn";
  const isPrimaryPaper =
    paper.paperType === "MIXED" && isPrimaryLevel(classLevel);
  const [picker, setPicker] = React.useState<{
    kind: SectionTypeOption;
    replaceQuestionId: string | null;
  } | null>(null);
  const pickerKind = picker?.kind ?? null;
  const replaceId = picker?.replaceQuestionId ?? null;
  const editingItem = replaceId
    ? items.find((item) => item.questionId === replaceId) ?? null
    : null;
  const editingPayload =
    editingItem && isGroupPayload(editingItem.snapshot.payload)
      ? editingItem.snapshot.payload
      : null;
  const usedGroupPrompts = React.useMemo(() => {
    const used = new Set<string>();
    for (const item of items) {
      if (item.questionId === replaceId) continue;
      if (!isGroupPayload(item.snapshot.payload)) continue;
      for (const entry of item.snapshot.payload.items) {
        const normalized = normalizeForCompare(entry.prompt);
        if (normalized) used.add(normalized);
      }
    }
    return used;
  }, [items, replaceId]);
  const usedKinds = React.useMemo(() => {
    const used = new Set<string>();
    for (const item of items) {
      if (isGroupPayload(item.snapshot.payload)) {
        used.add(item.snapshot.payload.groupKind);
      }
    }
    return used;
  }, [items]);

  function applyGroupSection(saved: GroupPickerSaved) {
    setItems((prev) => {
      const row: PaperBuilderItem = {
        questionId: saved.questionId,
        marks: clampItemMarks(saved.marks),
        snapshot: saved.snapshot,
      };
      const base = prev.filter(
        (item) => item.questionId !== saved.questionId || item.questionId === replaceId,
      );
      if (!replaceId) return [...base, row];
      return base.map((item) =>
        item.questionId === replaceId ? row : item,
      );
    });
    setLiveIds((prev) => new Set(prev).add(saved.questionId));
    setPicker(null);
  }

  function addQuestion(
    snapshot: PaperQuestionSnapshot,
    fallbackMarks: number | null,
  ) {
    if (!editable) return;
    if (items.length >= MAX_PAPER_ITEMS) {
      toast.error(
        t("A paper can hold up to {count} questions.", {
          count: MAX_PAPER_ITEMS,
        }),
      );
      return;
    }
    if (items.some((item) => item.questionId === snapshot.questionId)) {
      toast.info(t("That question is already in this paper."));
      return;
    }
    setItems((prev) => [
      ...prev,
      {
        questionId: snapshot.questionId,
        marks: clampItemMarks(fallbackMarks ?? snapshot.marks),
        snapshot,
      },
    ]);
  }

  function removeQuestion(questionId: string) {
    setItems((prev) => prev.filter((item) => item.questionId !== questionId));
  }

  function updateMarks(questionId: string, value: number) {
    setItems((prev) =>
      prev.map((item) =>
        item.questionId === questionId
          ? { ...item, marks: clampItemMarks(value) }
          : item,
      ),
    );
  }

  function moveQuestion(index: number, direction: -1 | 1) {
    setItems((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  }

  const dragFrom = React.useRef<number | null>(null);

  function handleDragOver(event: React.DragEvent, index: number) {
    event.preventDefault();
    const from = dragFrom.current;
    if (from === null || from === index) return;
    setItems((prev) => {
      if (from >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(index, 0, moved);
      return next;
    });
    dragFrom.current = index;
  }

  function handleUpdated(
    questionId: string,
    patch: {
      payload: PaperQuestionSnapshot["payload"];
      marks: number | null;
      language: PaperQuestionSnapshot["language"];
      version: number;
      fingerprint: string;
    },
  ) {
    const apply = (snapshot: PaperQuestionSnapshot): PaperQuestionSnapshot => ({
      ...snapshot,
      payload: patch.payload,
      marks: patch.marks,
      language: patch.language,
      version: patch.version,
      fingerprint: patch.fingerprint,
      capturedAt: new Date().toISOString(),
    });
    setItems((prev) =>
      prev.map((item) =>
        item.questionId === questionId
          ? { ...item, snapshot: apply(item.snapshot) }
          : item,
      ),
    );
    setModal((current) =>
      current && current.snapshot.questionId === questionId
        ? { ...current, snapshot: apply(current.snapshot) }
        : current,
    );
  }

  function handleForked(sourceId: string, snapshot: PaperQuestionSnapshot) {
    setLiveIds((prev) => new Set(prev).add(snapshot.questionId));
    setItems((prev) =>
      prev.map((item) =>
        item.questionId === sourceId
          ? {
              ...item,
              questionId: snapshot.questionId,
              snapshot,
              marks: clampItemMarks(item.marks ?? snapshot.marks),
            }
          : item,
      ),
    );
    setModal((current) =>
      current ? { ...current, snapshot } : current,
    );
  }

  function handlePaperEdited(questionId: string, edit: PaperItemEdit) {
    const validation = validateQuestionDraft(edit.draft);
    if (!validation.ok) {
      toast.error(t.text(validation.error));
      return;
    }
    const apply = (snapshot: PaperQuestionSnapshot): PaperQuestionSnapshot => ({
      ...snapshot,
      language: edit.language,
      payload: validation.payload,
      marks: validation.marks,
      editedInPaper: true,
      capturedAt: new Date().toISOString(),
    });
    setItems((prev) =>
      prev.map((item) =>
        item.questionId === questionId
          ? {
              ...item,
              marks: clampItemMarks(validation.marks),
              edit,
              snapshot: apply(item.snapshot),
            }
          : item,
      ),
    );
    setModal((current) =>
      current && current.snapshot.questionId === questionId
        ? {
            ...current,
            marks: clampItemMarks(validation.marks),
            snapshot: apply(current.snapshot),
          }
        : current,
    );
  }

  function randomize() {
    if (!editable || items.length < 2) return;
    setItems((prev) => {
      const next = [...prev];
      for (let index = next.length - 1; index > 0; index -= 1) {
        const swap = Math.floor(Math.random() * (index + 1));
        [next[index], next[swap]] = [next[swap], next[index]];
      }
      return next;
    });
    toast.success(t("Question order randomized."));
  }

  function applyCopied(next: PaperBuilderItem[]) {
    setItems(next);
    setCopyOpen(false);
    for (const item of next) {
      if (!item.snapshot.institutionId) {
        setLiveIds((prev) => new Set(prev).add(item.questionId));
      }
    }
  }

  const modalCanEditBank = Boolean(
    modal &&
      editable &&
      liveIds.has(modal.snapshot.questionId) &&
      modal.snapshot.institutionId === institutionId &&
      (questionScope === "ALL" || modal.snapshot.createdById === userId),
  );
  const modalInPaper = modal
    ? items.some((item) => item.questionId === modal.snapshot.questionId)
    : false;
  const modalCanEditInPaper = Boolean(modal && editable && modalInPaper);
  const modalCanEditQuestion = modalCanEditBank || modalCanEditInPaper;

  const saveLabel = (() => {
    if (saveState === "saving") return t("Saving…");
    if (saveState === "error") return t("Not saved");
    if (dirty) return t("Unsaved changes");
    if (savedAt) {
      return t("Saved {time}", {
        time: timeFormat.format(new Date(savedAt)),
      });
    }
    return t("All changes saved");
  })();

  const targetPercent =
    paper.targetCount && paper.targetCount > 0
      ? Math.min(100, Math.round((items.length / paper.targetCount) * 100))
      : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={paper.examId ? `/exams/${paper.examId}` : "/papers"}
          className="flex w-fit items-center gap-2 text-sm text-muted-foreground transition hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {paper.examName ?? t("Papers")}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setPreviewOpen(true)}>
            <Eye />
            {t("Preview")}
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={`/papers/${paper.id}/preview`} target="_blank">
              <Printer />
              {t("Print")}
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setVersionsOpen(true)}
          >
            <History />
            {t("Versions")}
            {versions.length > 0 ? (
              <span className="text-muted-foreground tabular-nums">
                {versions.length}
              </span>
            ) : null}
          </Button>
          {editable ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCopyOpen(true)}
              disabled={finalizedSets.length === 0}
              title={
                finalizedSets.length === 0
                  ? t("Finalise another set of this subject to copy from it")
                  : undefined
              }
            >
              <Copy />
              {t("Copy from set")}
            </Button>
          ) : null}
          {editable ? (
            <Button
              variant="outline"
              size="sm"
              onClick={randomize}
              disabled={items.length < 2}
            >
              <Shuffle />
              {t("Randomize")}
            </Button>
          ) : null}
          {editable ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void runSave()}
              disabled={saveState === "saving" || !dirty}
            >
              {saveState === "saving" ? <Loader2 className="animate-spin" /> : <Save />}
              {t("Save")}
            </Button>
          ) : null}
          {canFinalize && !readOnly ? (
            <Button
              variant="brand"
              size="sm"
              onClick={() => setFinalizeOpen(true)}
            >
              <Check />
              {t("Finalise")}
            </Button>
          ) : null}
          {canDelete ? (
            <DeletePaperDialog
              paperId={paper.id}
              paperTitle={title || paper.title}
              redirectTo={paper.examId ? `/exams/${paper.examId}` : "/papers"}
              trigger={
                <Button variant="ghost" size="sm" aria-label={t("Delete paper")}>
                  <Trash2 className="text-destructive" />
                </Button>
              }
            />
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{t.text(PAPER_TYPE_LABEL[paper.paperType])}</Badge>
          <Badge
            variant={readOnly ? "success" : status === "DRAFT" ? "muted" : "brand"}
          >
            {paper.statusLabel}
          </Badge>
          <span className="text-sm text-muted-foreground">
            {paper.className} · {paper.subjectName}
          </span>
          {editable ? (
            <span
              className={cn(
                "ml-auto flex items-center gap-1.5 text-xs",
                saveState === "error" ? "text-danger" : "text-muted-foreground",
              )}
              aria-live="polite"
              title={saveError ?? undefined}
            >
              {saveState === "saving" ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : saveState === "error" ? (
                <AlertTriangle className="size-3.5" />
              ) : null}
              {saveLabel}
              {saveState === "error" ? (
                <button
                  type="button"
                  className="font-medium text-brand underline-offset-2 hover:underline"
                  onClick={() => void runSave()}
                >
                  {t("Retry")}
                </button>
              ) : null}
            </span>
          ) : null}
        </div>

        {editable ? (
          <>
            <h1 className="sr-only">{title || t("Untitled paper")}</h1>
            <Input
              aria-label={t("Paper title")}
              value={title}
              maxLength={160}
              onChange={(event) => setTitle(event.target.value)}
              className="h-auto border-transparent bg-transparent px-0 py-1 text-2xl font-semibold shadow-none focus-visible:bg-transparent focus-visible:ring-0"
            />
          </>
        ) : (
          <h1 className="py-1 text-2xl font-semibold">{title}</h1>
        )}
        {editable ? (
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={t("Set name")}
              placeholder={t("Set A")}
              value={setName}
              maxLength={40}
              onChange={(event) => setSetName(event.target.value)}
              className="h-8 w-32 text-sm"
            />
            <Input
              aria-label={t("Set name in Bangla")}
              placeholder="ক সেট"
              value={setNameBn}
              maxLength={40}
              onChange={(event) => setSetNameBn(event.target.value)}
              className="h-8 w-32 text-sm"
            />
            <span className="text-xs text-muted-foreground">
              {t("Set name printed on the paper")}
            </span>
          </div>
        ) : paper.setName || paper.setNameBn ? (
          <p className="text-sm text-muted-foreground">
            {paper.setNameBn || paper.setName}
            {paper.setName && paper.setNameBn ? ` · ${paper.setName}` : ""}
          </p>
        ) : null}
        {readOnly ? (
          <p className="text-sm text-muted-foreground">
            {t(
              "This paper is finalised and read-only. Open a version to see exactly what was saved.",
            )}
          </p>
        ) : null}
      </div>

      <Card className="grid gap-4 p-5 sm:grid-cols-[minmax(0,1fr)_150px]">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <span className="tabular-nums">
              <span className="font-semibold">{items.length}</span>
              {paper.targetCount ? (
                <span className="text-muted-foreground">
                  {" "}
                  / {paper.targetCount} {t("questions")}
                </span>
              ) : (
                <span className="text-muted-foreground"> {t("questions")}</span>
              )}
            </span>
            <span className="tabular-nums">
              <span className="font-semibold">{totalMarks}</span>
              {paper.targetMarks ? (
                <span className="text-muted-foreground">
                  {" "}
                  / {paper.targetMarks} {t("marks")}
                </span>
              ) : (
                <span className="text-muted-foreground"> {t("marks")}</span>
              )}
            </span>
            {duplicateIds.length > 0 ? (
              <span className="flex items-center gap-1.5 text-xs text-warning">
                <AlertTriangle className="size-3.5" />
                {t.plural(duplicateIds.length, {
                  one: "{count} possible duplicate",
                  other: "{count} possible duplicates",
                })}
              </span>
            ) : null}
          </div>
          {targetPercent !== null ? (
            <div className="h-2 w-full max-w-md overflow-hidden rounded-full bg-surface-alt">
              <div
                className="h-full rounded-full bg-brand transition-[width]"
                style={{ width: `${targetPercent}%` }}
              />
            </div>
          ) : null}
          {editable ? (
            <Textarea
              aria-label={t("Paper instructions")}
              placeholder={t(
                "Instructions shown at the top of the paper (optional)",
              )}
              value={instructions}
              maxLength={4000}
              rows={2}
              onChange={(event) => setInstructions(event.target.value)}
            />
          ) : instructions ? (
            <p className="text-sm text-muted-foreground">{instructions}</p>
          ) : null}
        </div>
        <div className="flex flex-col gap-2">
          <label
            htmlFor="paper-duration"
            className="text-xs font-medium text-muted-foreground"
          >
            {t("Duration (minutes)")}
          </label>
          <Input
            id="paper-duration"
            type="number"
            inputMode="numeric"
            min={1}
            max={600}
            placeholder="—"
            value={duration}
            disabled={!editable}
            onChange={(event) => setDuration(event.target.value)}
          />
        </div>
      </Card>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">
              {t("Questions")}
              <span className="ml-1.5 font-normal text-muted-foreground tabular-nums">
                {items.length}
              </span>
            </h2>
            {editable ? (
              <span className="text-xs text-muted-foreground">
                {t("Drag to reorder")}
              </span>
            ) : null}
          </div>

          {duplicateIds.length > 0 ? (
            <div className="flex items-start gap-2 rounded-2xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <p>
                {t(
                  "Some questions repeat the same content. Check the highlighted rows before finalising.",
                )}
              </p>
            </div>
          ) : null}

          {items.length === 0 ? (
            <Card className="p-2">
              <EmptyState
                icon={Plus}
                title={t("No questions yet")}
                description={
                  editable
                    ? t(
                        "Search the question library on the right and add questions to start the paper.",
                      )
                    : t("This paper has no questions.")
                }
              />
            </Card>
          ) : (
            <ol className="flex flex-col gap-2">
              {items.map((item, index) => {
                const duplicate = duplicateIds.includes(item.questionId);
                const groupPayload = isGroupPayload(item.snapshot.payload)
                  ? item.snapshot.payload
                  : null;
                const groupLabel = groupPayload
                  ? payloadLabel(
                      groupPayload,
                      sectionTypes.find(
                        (entry) => entry.key === groupPayload.groupKind,
                      ),
                    )
                  : null;
                return (
                  <li
                    key={item.questionId}
                    onDragOver={(event) => handleDragOver(event, index)}
                    className={cn(
                      "rounded-3xl border bg-card p-3 transition",
                      duplicate ? "border-warning/50" : "border-border/60",
                    )}
                  >
                    <div className="flex flex-wrap items-start gap-2.5">
                      {editable ? (
                        <span
                          draggable
                          aria-label={t("Reorder question {number}", {
                            number: index + 1,
                          })}
                          role="button"
                          tabIndex={-1}
                          onDragStart={(event) => {
                            dragFrom.current = index;
                            event.dataTransfer.effectAllowed = "move";
                            event.dataTransfer.setData(
                              "text/plain",
                              String(index),
                            );
                          }}
                          onDragEnd={() => {
                            dragFrom.current = null;
                          }}
                          className="mt-1 cursor-grab touch-none text-muted-foreground/70 active:cursor-grabbing"
                        >
                          <GripVertical className="size-4" />
                        </span>
                      ) : null}
                      <span className="mt-0.5 w-6 shrink-0 text-sm font-medium text-muted-foreground tabular-nums">
                        {index + 1}.
                      </span>
                      <div className="min-w-0 flex-1 basis-40">
                        {groupPayload && groupLabel ? (
                          <>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant="brand">
                                {bengali ? groupLabel.labelBn : groupLabel.label}
                              </Badge>
                              <span className="rounded-full bg-surface px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
                                {sectionFormula(groupPayload, bengali)}
                              </span>
                              {duplicate ? (
                                <Badge variant="warning">{t("Duplicate")}</Badge>
                              ) : null}
                            </div>
                            <p className="mt-1.5 line-clamp-1 text-sm text-muted-foreground">
                              {sectionInstruction(groupPayload, bengali)}
                            </p>
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {groupPayload.items.slice(0, 6).map((entry, chip) => (
                                <span
                                  key={chip}
                                  className="max-w-40 truncate rounded-full border border-border/60 bg-surface/60 px-2 py-0.5 text-xs"
                                >
                                  {stripHtml(entry.prompt)}
                                </span>
                              ))}
                              {groupPayload.items.length > 6 ? (
                                <span className="rounded-full bg-surface px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
                                  +{groupPayload.items.length - 6}
                                </span>
                              ) : null}
                            </div>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setModal({
                                  snapshot: item.snapshot,
                                  inPaper: true,
                                  marks: item.marks,
                                })
                              }
                              className="block w-full text-left"
                            >
                              <p className="line-clamp-2 text-sm leading-relaxed">
                                {payloadExcerpt(item.snapshot.payload, 180) ||
                                  t("Untitled question")}
                              </p>
                            </button>
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              <Badge variant="outline">
                                {item.snapshot.type === "GROUP"
                                  ? item.snapshot.type
                                  : t(item.snapshot.type)}
                              </Badge>
                              <span className="text-xs text-muted-foreground">
                                {languageLabel(item.snapshot.language)}
                              </span>
                              {item.snapshot.institutionId === null ? (
                                <Badge variant="brand">{t("Global")}</Badge>
                              ) : null}
                              {duplicate ? (
                                <Badge variant="warning">{t("Duplicate")}</Badge>
                              ) : null}
                            </div>
                          </>
                        )}
                      </div>
                      <div className="ml-auto flex shrink-0 items-center gap-1">
                        {groupPayload ? (
                          <span
                            className="w-16 text-center text-sm font-medium tabular-nums"
                            title={t("Marks come from the section")}
                          >
                            {item.marks}
                          </span>
                        ) : (
                          <Input
                            aria-label={t("Marks for question {number}", {
                              number: index + 1,
                            })}
                            type="number"
                            inputMode="decimal"
                            min={0.5}
                            max={100}
                            step={0.5}
                            value={item.marks}
                            disabled={!editable}
                            onChange={(event) =>
                              updateMarks(
                                item.questionId,
                                Number.parseFloat(event.target.value),
                              )
                            }
                            className="h-9 w-16 px-2 text-center tabular-nums"
                          />
                        )}
                        {editable ? (
                          <>
                            {groupPayload ? (
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={t("Edit section {number}", {
                                  number: index + 1,
                                })}
                                onClick={() => {
                                  const option = sectionOptionFor(
                                    groupPayload,
                                    sectionTypes,
                                  );
                                  if (!option) return;
                                  setPicker({
                                    kind: option,
                                    replaceQuestionId: item.questionId,
                                  });
                                }}
                              >
                                <Pencil />
                              </Button>
                            ) : null}
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={t("Move question {number} up", {
                                number: index + 1,
                              })}
                              disabled={index === 0}
                              onClick={() => moveQuestion(index, -1)}
                            >
                              <ChevronUp />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={t("Move question {number} down", {
                                number: index + 1,
                              })}
                              disabled={index === items.length - 1}
                              onClick={() => moveQuestion(index, 1)}
                            >
                              <ChevronDown />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={t("Remove question {number}", {
                                number: index + 1,
                              })}
                              onClick={() => removeQuestion(item.questionId)}
                            >
                              <Trash2 />
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {editable && canAddQuestions ? (
          <div className="flex flex-col gap-3">
            {isPrimaryPaper ? (
              <Card className="flex flex-col gap-2.5 p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-sm font-semibold">{t("Add a section")}</h2>
                  <span className="text-xs text-muted-foreground">
                    {t("Question types")}
                  </span>
                </div>
                <div className="flex flex-col gap-1.5">
                  {sectionTypes.map((def) => {
                    const added = usedKinds.has(def.key);
                    return (
                      <Button
                        key={def.id}
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={limitReached || added}
                        title={
                          added
                            ? t("This section is already in the paper.")
                            : undefined
                        }
                        onClick={() =>
                          setPicker({ kind: def, replaceQuestionId: null })
                        }
                        className="justify-between"
                      >
                        <span className="truncate">
                          {bengali ? def.labelBn : def.label}
                        </span>
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                          {added
                            ? t("Added")
                            : defaultSectionMarks(
                                def.perItemMarks,
                                def.defaultChoose,
                                bengali,
                              )}
                        </span>
                      </Button>
                    );
                  })}
                </div>
              </Card>
            ) : null}
            <BuilderSearch
              paperId={paper.id}
              chapters={chapters}
              addedIds={addedIds}
              limitReached={limitReached}
              onAdd={(item) =>
                addQuestion(snapshotFromSearch(item), item.marks)
              }
              onPreview={(item) =>
                setModal({
                  snapshot: snapshotFromSearch(item),
                  inPaper: addedIds.has(item.id),
                  marks: clampItemMarks(item.marks),
                })
              }
            />
          </div>
        ) : null}
      </div>

      {picker && pickerKind ? (
        <PaperGroupPicker
          key={`${picker.kind.key}:${picker.replaceQuestionId ?? "new"}`}
          open
          onOpenChange={(open) => {
            if (!open) setPicker(null);
          }}
          paperId={paper.id}
          kind={pickerKind}
          bengali={bengali}
          pool={groupPool[picker.kind.key] ?? []}
          chapters={chapters}
          initialItems={editingPayload?.items ?? []}
          initialPerItemMarks={
            editingPayload?.perItemMarks ?? pickerKind.perItemMarks
          }
          initialChoose={
            editingPayload ? editingPayload.choose : pickerKind.defaultChoose
          }
          initialInstruction={editingPayload?.instruction ?? ""}
          initialLayout={editingPayload?.layout ?? "block"}
          replaceQuestionId={picker.replaceQuestionId}
          usedPrompts={usedGroupPrompts}
          canGenerate={canGenerate}
          blocked={limitReached && !picker.replaceQuestionId}
          onSaved={applyGroupSection}
        />
      ) : null}

      <QuestionModal
        question={modal}
        paperId={paper.id}
        inPaper={modalInPaper}
        canEditQuestion={modalCanEditQuestion}
        canEditInPaper={modalCanEditInPaper}
        canForkQuestion={Boolean(
          modal && canFork && (modal.snapshot.institutionId === null || modal.snapshot.editedInPaper),
        )}
        canAdd={editable && !limitReached}
        onClose={() => setModal(null)}
        onAdd={
          modal && !modalInPaper
            ? () => {
                addQuestion(modal.snapshot, modal.snapshot.marks);
                setModal((current) =>
                  current ? { ...current, inPaper: true } : current,
                );
              }
            : null
        }
        onUpdated={handleUpdated}
        onPaperEdited={handlePaperEdited}
        onForked={handleForked}
      />

      <PreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        paper={{
          title: payload.title || paper.title,
          paperType: paper.paperType,
          className: paper.className,
          subjectName: paper.subjectName,
          examName: paper.examName,
          setLabel: payload.setNameBn || payload.setName || null,
          totalMarks,
          durationMin: payload.durationMin,
          instructions: payload.instructions || null,
        }}
        items={items}
      />

      <CopyFromSetDialog
        open={copyOpen}
        onOpenChange={setCopyOpen}
        paperId={paper.id}
        sources={finalizedSets}
        currentCount={items.length}
        onCopied={applyCopied}
      />

      <VersionsDialog
        open={versionsOpen}
        onOpenChange={setVersionsOpen}
        versions={versions}
      />

      <FinalizeDialog
        open={finalizeOpen}
        onOpenChange={setFinalizeOpen}
        itemCount={items.length}
        totalMarks={totalMarks}
        duplicates={duplicateIds.length}
        onConfirm={async (reason) => {
          const flushed = await flush();
          if (!flushed) {
            return {
              ok: false,
              error: t("Your latest changes could not be saved. Try again."),
            };
          }
          return finalizePaper({ paperId: paper.id, reason });
        }}
        onFinalized={(version) => {
          setStatus("FINALIZED");
          toast.success(t("Paper finalised as version {version}.", { version }));
          router.refresh();
        }}
      />
    </div>
  );
}
