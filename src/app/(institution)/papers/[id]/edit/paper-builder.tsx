"use client";

import * as React from "react";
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
  ScanLine,
  Settings2,
  Shuffle,
  Trash2,
  Type,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { QuestionBody } from "@/components/questions/question-body";
import { BACK_LINK_CLASS } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { MathText } from "@/components/ui/math-text";
import { VerticalMath } from "@/components/questions/vertical-math";
import { WritingGridView } from "@/components/questions/writing-grid";
import { Textarea } from "@/components/ui/textarea";
import { useLocale, useT } from "@/i18n/client";
import { PAPER_TYPE_LABEL } from "@/lib/exam-status";
import {
  groupKindDef,
  isPrimaryLevel,
  sectionInstruction,
  sectionMarks,
  type GroupPayload,
  type SectionTypeOption,
} from "@/lib/group-kinds";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import {
  draftFromPayload,
  formatStimulusInstruction,
  isGroupPayload,
  isStimulusMcqPayload,
  normalizeForCompare,
  QUESTION_LANGUAGES,
  payloadExcerpt,
  stripHtml,
  validateQuestionDraft,
  type QuestionPayload,
} from "@/lib/questions";
import { PaperGroupHeading } from "@/components/papers/paper-group-heading";
import { autosavePaper, finalizePaper } from "@/lib/paper-actions";
import {
  effectivePaperMarks,
  flattenGroups,
  groupEffectiveMarks,
  groupHeading,
  groupMarksFormula,
  groupNumbering,
  groupPaperItems,
  isGroupBlock,
  isGroupedGroup,
  isPartGroup,
  isPassageGroup,
  newPartGroupKey,
  partPlacements,
  partsBefore,
  typeLabelFor,
  type PaperGroup,
  type PaperPartAlign,
} from "@/lib/paper-groups";
import { DeletePaperDialog } from "../../delete-paper-dialog";
import type {
  PaperBuilderItem,
  PaperItemEdit,
  PaperQuestionSearchItem,
  PaperQuestionSnapshot,
  PaperSectionSettings,
  PaperSectionTitle,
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
import { GroupSettingsDialog } from "./group-settings-dialog";
import { PaperGroupPicker, type GroupPickerSaved } from "./paper-group-picker";
import { PartSettingsDialog } from "./part-settings-dialog";
import { PreviewDialog } from "./preview-dialog";
import { QuestionModal } from "./question-modal";
import { ScanToPaperDialog } from "./scan-to-paper-dialog";
import { VersionsDialog } from "./versions-dialog";
import { VisualSheetEditor } from "./visual-sheet-editor";
import type { ScanUploaderQuota } from "@/components/scan/scan-uploader";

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
    questionTypeKey: item.questionTypeKey,
    sourceType: item.sourceType,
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
  type: { label: string; labelBn: string } | null | undefined,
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
  initialSections,
  voiceEnabled,
  liveQuestionIds,
  classLevel,
  sectionTypes,
  groupPool,
  canGenerate,
  versions,
  chapters,
  sourceTypes,
  questionTypeKeys,
  finalizedSets,
  canEdit,
  canFinalize,
  canDelete,
  canAddQuestions,
  canFork,
  questionScope,
  userId,
  institutionId,
  scan,
}: {
  paper: BuilderPaper;
  initialItems: PaperBuilderItem[];
  initialSections: PaperSectionTitle[];
  voiceEnabled: boolean;
  liveQuestionIds: string[];
  classLevel: number | null;
  sectionTypes: SectionTypeOption[];
  groupPool: GroupPool;
  canGenerate: boolean;
  versions: PaperVersionMeta[];
  chapters: { id: string; title: string; titleBn: string | null }[];
  sourceTypes: string[];
  questionTypeKeys: string[];
  finalizedSets: CopySource[];
  canEdit: boolean;
  canFinalize: boolean;
  canDelete: boolean;
  canAddQuestions: boolean;
  canFork: boolean;
  questionScope: "ALL" | "OWN" | "ASSIGNED" | null;
  userId: string;
  institutionId: string;
  scan?: {
    enabled: boolean;
    configured: boolean;
    quota: ScanUploaderQuota;
    classId: string;
    classNameBn: string | null;
    classSubjectId: string;
  };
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
  const [scanOpen, setScanOpen] = React.useState(false);
  const [instructions, setInstructions] = React.useState(paper.instructions);
  const [duration, setDuration] = React.useState(
    paper.durationMin != null ? String(paper.durationMin) : "",
  );
  const [items, setItems] = React.useState<PaperBuilderItem[]>(initialItems);
  const [sections, setSections] = React.useState<PaperSectionTitle[]>(() =>
    flattenGroups(groupPaperItems(initialItems, initialSections, sectionTypes))
      .sections,
  );
  const [settingsKey, setSettingsKey] = React.useState<string | null>(null);
  const [partDialogKey, setPartDialogKey] = React.useState<string | null>(null);
  const [viewMode, setViewMode] = React.useState<"cards" | "visual">("cards");
  const [builderTab, setBuilderTab] = React.useState<"paper" | "bank">("paper");
  const tabBarRef = React.useRef<HTMLDivElement | null>(null);
  const [showFloatingTabs, setShowFloatingTabs] = React.useState(false);

  React.useEffect(() => {
    if (!editable || !canAddQuestions) return;
    let lastY = window.scrollY;
    const onScroll = () => {
      const currentY = window.scrollY;
      const el = tabBarRef.current;
      const pastTop = el ? el.getBoundingClientRect().bottom < 0 : false;
      const delta = currentY - lastY;
      if (!pastTop) {
        setShowFloatingTabs(false);
      } else if (delta < -4) {
        setShowFloatingTabs(true);
      } else if (delta > 4) {
        setShowFloatingTabs(false);
      }
      lastY = currentY;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [editable, canAddQuestions]);
  const groups = React.useMemo(
    () => groupPaperItems(items, sections, sectionTypes),
    [items, sections, sectionTypes],
  );
  const placements = React.useMemo(() => partPlacements(groups), [groups]);
  const settingsGroup = settingsKey
    ? (groups.find((group) => group.key === settingsKey) ?? null)
    : null;
  const partDialogGroup = partDialogKey
    ? (groups.find((group) => group.key === partDialogKey) ?? null)
    : null;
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
      sections: sections.map(
        ({
          key,
          title,
          choose,
          instruction,
          hideTitle,
          hideMarks,
          resetNumbering,
          display,
          partBackground,
          partBold,
          partAlign,
          anchorQuestionId,
        }) => {
          const trimmed = instruction?.trim();
          const part = isPartGroup(key);
          return {
            key,
            title: title.trim(),
            ...(choose != null ? { choose } : {}),
            ...(trimmed ? { instruction: trimmed } : {}),
            ...(hideTitle ? { hideTitle: true } : {}),
            ...(hideMarks ? { hideMarks: true } : {}),
            ...(resetNumbering ? { resetNumbering: true } : {}),
            ...(display === "grouped" ? { display } : {}),
            ...(part && partBackground === false ? { partBackground: false } : {}),
            ...(part && partBold === false ? { partBold: false } : {}),
            ...(part && partAlign ? { partAlign } : {}),
            ...(part && anchorQuestionId ? { anchorQuestionId } : {}),
          };
        },
      ),
    };
  }, [title, setName, setNameBn, instructions, duration, items, sections]);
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
  const totalMarks = React.useMemo(() => effectivePaperMarks(groups), [groups]);
  const addedIds = React.useMemo(
    () => new Set(items.map((item) => item.questionId)),
    [items],
  );
  const bengali = locale === "bn";
  const numbering = React.useMemo(
    () => groupNumbering(groups, bengali),
    [groups, bengali],
  );
  const limitReached = items.length >= MAX_PAPER_ITEMS;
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

  /** Re-groups the flat list and keeps the saved group order in sync. */
  function applyLayout(
    nextItems: PaperBuilderItem[],
    nextSections: PaperSectionTitle[] = sections,
  ) {
    const layout = flattenGroups(
      groupPaperItems(nextItems, nextSections, sectionTypes),
    );
    setItems(layout.items);
    setSections(layout.sections);
  }

  function sectionOrder(nextGroups: readonly PaperGroup[]) {
    return nextGroups.map(
      ({
        key,
        title,
        choose,
        instruction,
        hideTitle,
        hideMarks,
        resetNumbering,
        display,
        partBackground,
        partBold,
        partAlign,
        anchorQuestionId,
      }: PaperGroup) => ({
        key,
        title,
        ...(choose != null ? { choose } : {}),
        ...(instruction ? { instruction } : {}),
        ...(hideTitle ? { hideTitle: true } : {}),
        ...(hideMarks ? { hideMarks: true } : {}),
        ...(resetNumbering ? { resetNumbering: true } : {}),
        ...(display === "grouped" ? { display } : {}),
        ...(partBackground === false ? { partBackground: false } : {}),
        ...(partBold === false ? { partBold: false } : {}),
        ...(partAlign ? { partAlign } : {}),
        ...(anchorQuestionId ? { anchorQuestionId } : {}),
      }),
    );
  }

  function moveGroup(key: string, direction: -1 | 1) {
    const index = groups.findIndex((group) => group.key === key);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= groups.length) return;
    const next = [...groups];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    applyLayout(
      next.flatMap((group) => group.items),
      sectionOrder(next),
    );
  }

  function renameGroup(key: string, title: string) {
    const nextTitle = title.slice(0, 120);
    setSections((prev) =>
      prev.some((section) => section.key === key)
        ? prev.map((section) =>
            section.key === key ? { ...section, title: nextTitle } : section,
          )
        : [...prev, { key, title: nextTitle }],
    );
  }

  function updateGroupSettings(key: string, settings: PaperSectionSettings) {
    setSections((prev) =>
      prev.some((section) => section.key === key)
        ? prev.map((section) =>
            section.key === key ? { ...section, ...settings } : section,
          )
        : [...prev, { key, title: "", ...settings }],
    );
  }

  function addPart() {
    if (!editable) return;
    const key = newPartGroupKey();
    setSections((prev) => [
      ...prev,
      { key, title: "", partBackground: true, partBold: true, partAlign: "left" },
    ]);
    setPartDialogKey(key);
  }

  function updatePart(
    key: string,
    settings: {
      title: string;
      partBackground: boolean;
      partBold: boolean;
      partAlign: PaperPartAlign;
    },
  ) {
    setSections((prev) =>
      prev.some((section) => section.key === key)
        ? prev.map((section) =>
            section.key === key ? { ...section, ...settings } : section,
          )
        : [...prev, { key, ...settings }],
    );
  }

  function removePart(key: string) {
    setSections((prev) => prev.filter((section) => section.key !== key));
  }

  function setPartAnchor(key: string, anchorQuestionId: string | null) {
    setSections((prev) =>
      prev.map((section) =>
        section.key === key
          ? { ...section, anchorQuestionId: anchorQuestionId ?? undefined }
          : section,
      ),
    );
  }

  /** Moves a part out of its group, printing it just before or after that group. */
  function movePartOut(key: string, groupKey: string, after: boolean) {
    setSections((prev) => {
      const part = prev.find((section) => section.key === key);
      if (!part) return prev;
      const rest = prev.filter((section) => section.key !== key);
      const owner = rest.findIndex((section) => section.key === groupKey);
      if (owner < 0) return prev;
      const cleared = { ...part };
      delete cleared.anchorQuestionId;
      const next = [...rest];
      next.splice(owner + (after ? 1 : 0), 0, cleared);
      return next;
    });
  }

  /** Drops a dragged part just above the hovered group's block. */
  function placePartAtBoundary(key: string, groupKey: string) {
    setSections((prev) => {
      const part = prev.find((section) => section.key === key);
      if (!part) return prev;
      const rest = prev.filter((section) => section.key !== key);
      const owner = rest.findIndex((section) => section.key === groupKey);
      if (owner < 0) return prev;
      const cleared = { ...part };
      delete cleared.anchorQuestionId;
      const next = [...rest];
      next.splice(owner, 0, cleared);
      return next;
    });
  }

  function movePart(key: string, direction: -1 | 1) {
    const placement = placements.get(key);
    if (!placement) {
      moveGroup(key, direction);
      return;
    }
    const order = items.map((item) => item.questionId);
    const index = order.indexOf(placement.beforeQuestionId);
    if (index < 0) return;
    const target = order[index + direction];
    if (target) setPartAnchor(key, target);
    else movePartOut(key, placement.groupKey, direction > 0);
  }

  function applyGroupSection(saved: GroupPickerSaved) {
    const row: PaperBuilderItem = {
      questionId: saved.questionId,
      marks: clampItemMarks(saved.marks),
      snapshot: saved.snapshot,
    };
    const base = items.filter(
      (item) => item.questionId !== saved.questionId || item.questionId === replaceId,
    );
    applyLayout(
      replaceId
        ? base.map((item) => (item.questionId === replaceId ? row : item))
        : [...base, row],
    );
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
    applyLayout([
      ...items,
      {
        questionId: snapshot.questionId,
        marks: clampItemMarks(fallbackMarks ?? snapshot.marks),
        snapshot,
      },
    ]);
  }

  function removeQuestion(questionId: string) {
    applyLayout(items.filter((item) => item.questionId !== questionId));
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

  function updateQuestionPayload(questionId: string, nextPayload: QuestionPayload) {
    if (!editable) return;
    const draft = draftFromPayload(nextPayload);
    const savable = draft !== null && validateQuestionDraft(draft).ok;
    setItems((prev) =>
      prev.map((item) =>
        item.questionId === questionId
          ? {
              ...item,
              snapshot: {
                ...item.snapshot,
                payload: nextPayload,
                editedInPaper: true,
                capturedAt: new Date().toISOString(),
              },
              // The autosave action only carries drafts and re-validates them,
              // so a sheet edit is sent the same way as a modal edit.
              ...(savable && draft
                ? { edit: { language: item.snapshot.language, draft } }
                : {}),
            }
          : item,
      ),
    );
  }

  function moveQuestion(groupKey: string, index: number, direction: -1 | 1) {
    const group = groups.find((entry) => entry.key === groupKey);
    if (!group) return;
    const target = index + direction;
    if (target < 0 || target >= group.items.length) return;
    const reordered = [...group.items];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    applyLayout(
      groups.flatMap((entry) =>
        entry.key === groupKey ? reordered : entry.items,
      ),
      sections,
    );
  }

  const dragFrom = React.useRef<{ groupKey: string; index: number } | null>(null);
  const dragGroupFrom = React.useRef<string | null>(null);
  const [partDropQuestion, setPartDropQuestion] = React.useState<string | null>(null);
  const [partDropBoundary, setPartDropBoundary] = React.useState<string | null>(null);

  function endPartDrag() {
    setPartDropQuestion(null);
    setPartDropBoundary(null);
  }

  /** While a part is dragged over a question row, dropping anchors it there. */
  function handlePartDragOver(event: React.DragEvent, questionId: string) {
    const from = dragGroupFrom.current;
    if (!from || !isPartGroup(from)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    if (partDropQuestion !== questionId) setPartDropQuestion(questionId);
    if (partDropBoundary) setPartDropBoundary(null);
  }

  function handlePartDrop(event: React.DragEvent, questionId: string) {
    const from = dragGroupFrom.current;
    if (!from || !isPartGroup(from)) return;
    event.preventDefault();
    event.stopPropagation();
    setPartAnchor(from, questionId);
    dragGroupFrom.current = null;
    endPartDrag();
  }

  function handleDragOver(
    event: React.DragEvent,
    groupKey: string,
    index: number,
  ) {
    if (dragGroupFrom.current && isPartGroup(dragGroupFrom.current)) return;
    event.preventDefault();
    const from = dragFrom.current;
    if (!from || from.groupKey !== groupKey || from.index === index) return;
    const group = groups.find((entry) => entry.key === groupKey);
    if (!group || from.index >= group.items.length) return;
    const reordered = [...group.items];
    const [moved] = reordered.splice(from.index, 1);
    reordered.splice(index, 0, moved);
    applyLayout(
      groups.flatMap((entry) =>
        entry.key === groupKey ? reordered : entry.items,
      ),
      sections,
    );
    dragFrom.current = { groupKey, index };
  }

  function handleGroupDragOver(event: React.DragEvent, groupKey: string) {
    const from = dragGroupFrom.current;
    if (!from || from === groupKey) return;
    if (isPartGroup(from)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      if (partDropBoundary !== groupKey) setPartDropBoundary(groupKey);
      if (partDropQuestion) setPartDropQuestion(null);
      return;
    }
    event.preventDefault();
    const fromIndex = groups.findIndex((entry) => entry.key === from);
    const toIndex = groups.findIndex((entry) => entry.key === groupKey);
    if (fromIndex < 0 || toIndex < 0) return;
    const next = [...groups];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    applyLayout(
      next.flatMap((group) => group.items),
      sectionOrder(next),
    );
    dragGroupFrom.current = groupKey;
  }

  /** Dropping a part on a group's block moves it just above that group. */
  function handleGroupDrop(event: React.DragEvent, groupKey: string) {
    const from = dragGroupFrom.current;
    if (!from || !isPartGroup(from)) return;
    event.preventDefault();
    placePartAtBoundary(from, groupKey);
    dragGroupFrom.current = null;
    endPartDrag();
  }

  function handleUpdated(
    questionId: string,
    patch: {
      payload: PaperQuestionSnapshot["payload"];
      marks: number | null;
      language: PaperQuestionSnapshot["language"];
      version: number;
      fingerprint: string;
      questionTypeKey?: string | null;
    },
  ) {
    const apply = (snapshot: PaperQuestionSnapshot): PaperQuestionSnapshot => ({
      ...snapshot,
      payload: patch.payload,
      marks: patch.marks,
      language: patch.language,
      version: patch.version,
      fingerprint: patch.fingerprint,
      ...(patch.questionTypeKey !== undefined
        ? { questionTypeKey: patch.questionTypeKey }
        : {}),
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
      ...(edit.draft.questionTypeKey !== undefined
        ? { questionTypeKey: edit.draft.questionTypeKey }
        : {}),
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

  function shuffle<T>(list: T[]) {
    const next = [...list];
    for (let index = next.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(Math.random() * (index + 1));
      [next[index], next[swap]] = [next[swap], next[index]];
    }
    return next;
  }

  function randomize() {
    if (!editable || items.length < 2) return;
    const shuffled = shuffle(groups).map((group) => ({
      ...group,
      items: shuffle(group.items),
    }));
    applyLayout(
      shuffled.flatMap((group) => group.items),
      sectionOrder(shuffled),
    );
    toast.success(t("Question order randomized."));
  }

  function applyCopied(
    next: PaperBuilderItem[],
    nextSections: PaperSectionTitle[],
  ) {
    applyLayout(next, nextSections);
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

  /** A part divider row; the anchor question (if any) lives in `placements`. */
  function renderPart(group: PaperGroup, groupIndex: number) {
    const filled = group.partBackground !== false;
    const bold = group.partBold !== false;
    const align = group.partAlign ?? "left";
    const placed = placements.has(group.key);
    return (
      <div className="flex items-center gap-1.5">
        {editable ? (
          <span
            draggable
            role="button"
            tabIndex={-1}
            aria-label={t("Reorder group")}
            onDragStart={(event) => {
              dragGroupFrom.current = group.key;
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", group.key);
              endPartDrag();
            }}
            onDragEnd={() => {
              dragGroupFrom.current = null;
              endPartDrag();
            }}
            className="cursor-grab touch-none text-muted-foreground/70 active:cursor-grabbing"
          >
            <GripVertical className="size-4" />
          </span>
        ) : null}
        <div
          className={cn(
            "min-w-0 flex-1 rounded-xl border px-4 py-2.5 text-sm",
            bold ? "font-bold" : "font-normal",
            filled
              ? "border-neutral-900 bg-neutral-900 text-white"
              : "border-border/60 bg-card text-foreground",
            align === "center"
              ? "text-center"
              : align === "right"
                ? "text-right"
                : "text-left",
          )}
        >
          {group.title.trim() || t("Part title")}
        </div>
        {editable ? (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("Part settings")}
              onClick={() => setPartDialogKey(group.key)}
            >
              <Settings2 />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("Move group up")}
              disabled={!placed && groupIndex === 0}
              onClick={() => movePart(group.key, -1)}
            >
              <ChevronUp />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("Move group down")}
              disabled={!placed && groupIndex === groups.length - 1}
              onClick={() => movePart(group.key, 1)}
            >
              <ChevronDown />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("Remove part")}
              onClick={() => removePart(group.key)}
            >
              <Trash2 />
            </Button>
          </>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          className={BACK_LINK_CLASS}
          onClick={() => {
            if (window.history.length > 1) {
              router.back();
            } else {
              router.push(paper.examId ? `/exams/${paper.examId}` : "/papers");
            }
          }}
        >
          <ArrowLeft className="size-3.5" />
          {paper.examName ?? t("Papers")}
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setPreviewOpen(true)}>
            <Eye />
            {t("Preview")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              // Open first so the popup block rule sees a click, then send the
              // tab to preview only once the latest edit has been saved.
              const preview = window.open("about:blank", "_blank");
              const flushed = await flush();
              if (!flushed) {
                preview?.close();
                toast.error(t("Your latest changes could not be saved. Try again."));
                return;
              }
              const href = `/papers/${paper.id}/preview`;
              if (preview) preview.location.replace(href);
              else window.location.assign(href);
            }}
          >
            <Printer />
            {t("Print")}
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
              onClick={() => {
                setBuilderTab("paper");
                addPart();
              }}
            >
              <Type />
              {t("Part Divider")}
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

      {editable && canAddQuestions ? (
        <>
          <div
            ref={tabBarRef}
            role="tablist"
            aria-label={t("Paper builder")}
            className="grid grid-cols-2 rounded-full border border-border/80 bg-white p-1 shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={builderTab === "paper"}
              onClick={() => setBuilderTab("paper")}
              className={cn(
                "flex items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition",
                builderTab === "paper"
                  ? "bg-brand text-white shadow-xs"
                  : "text-brand hover:bg-surface/60",
              )}
            >
              <span>{t("Question Paper")}</span>
              <span
                className={cn(
                  "inline-flex min-w-6 items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums",
                  builderTab === "paper"
                    ? "bg-white text-brand"
                    : "bg-brand text-white",
                )}
              >
                {items.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={builderTab === "bank"}
              onClick={() => setBuilderTab("bank")}
              className={cn(
                "flex items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition",
                builderTab === "bank"
                  ? "bg-brand text-white shadow-xs"
                  : "text-brand hover:bg-surface/60",
              )}
            >
              <span>{t("Questions Bank")}</span>
            </button>
          </div>

          <div
            role="tablist"
            aria-label={t("Paper builder")}
            aria-hidden={!showFloatingTabs}
            className={cn(
              "fixed top-3 left-1/2 z-40 grid w-[min(calc(100vw-2rem),48rem)] -translate-x-1/2 grid-cols-2 rounded-full border border-border/80 bg-white/95 p-1 shadow-lg backdrop-blur-sm transition-all duration-200 ease-out",
              showFloatingTabs
                ? "translate-y-0 opacity-100"
                : "pointer-events-none -translate-y-16 opacity-0",
            )}
          >
            <button
              type="button"
              role="tab"
              tabIndex={showFloatingTabs ? 0 : -1}
              aria-selected={builderTab === "paper"}
              onClick={() => setBuilderTab("paper")}
              className={cn(
                "flex items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition",
                builderTab === "paper"
                  ? "bg-brand text-white shadow-xs"
                  : "text-brand hover:bg-surface/60",
              )}
            >
              <span>{t("Question Paper")}</span>
              <span
                className={cn(
                  "inline-flex min-w-6 items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums",
                  builderTab === "paper"
                    ? "bg-white text-brand"
                    : "bg-brand text-white",
                )}
              >
                {items.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              tabIndex={showFloatingTabs ? 0 : -1}
              aria-selected={builderTab === "bank"}
              onClick={() => setBuilderTab("bank")}
              className={cn(
                "flex items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition",
                builderTab === "bank"
                  ? "bg-brand text-white shadow-xs"
                  : "text-brand hover:bg-surface/60",
              )}
            >
              <span>{t("Questions Bank")}</span>
            </button>
          </div>
        </>
      ) : null}

      {builderTab === "bank" && editable && canAddQuestions ? (
        isPrimaryPaper ? (
          <Card className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold">{t("Add a section")}</h2>
              <span className="text-xs text-muted-foreground">
                {t("Question types")}
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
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
                      added ? t("This section is already in the paper.") : undefined
                    }
                    onClick={() => {
                      setPicker({
                        kind: def,
                        replaceQuestionId: null,
                      });
                    }}
                    className="h-auto justify-between rounded-xl py-2.5"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      {added ? (
                        <Check className="size-3.5 shrink-0 text-brand" />
                      ) : (
                        <Plus className="size-3.5 shrink-0 text-muted-foreground" />
                      )}
                      <span className="truncate">
                        {bengali ? def.labelBn : def.label}
                      </span>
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
        ) : (
          <BuilderSearch
            paperId={paper.id}
            chapters={chapters}
            sourceTypes={sourceTypes}
            questionTypeKeys={questionTypeKeys}
            sectionTypes={sectionTypes}
            bengali={bengali}
            addedIds={addedIds}
            limitReached={limitReached}
            onAdd={(item) => addQuestion(snapshotFromSearch(item), item.marks)}
          />
        )
      ) : (
        <>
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
              <span className="text-muted-foreground"> {t("questions")}</span>
            </span>
            <span className="tabular-nums">
              <span className="font-semibold">{totalMarks}</span>
              <span className="text-muted-foreground"> {t("marks")}</span>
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

      <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <h2 className="text-sm font-semibold">
                {t("Questions")}
                <span className="ml-1.5 font-normal text-muted-foreground tabular-nums">
                  {items.length}
                </span>
              </h2>
              {editable && viewMode === "cards" ? (
                <span className="hidden text-xs text-muted-foreground sm:inline">
                  {t("Drag questions and parts anywhere")}
                </span>
              ) : null}
            </div>

            <div
              role="radiogroup"
              aria-label={t("Builder view")}
              className="inline-flex rounded-xl border border-border/80 bg-surface p-1"
            >
              <button
                type="button"
                role="radio"
                aria-checked={viewMode === "cards"}
                onClick={() => setViewMode("cards")}
                className={cn(
                  "rounded-lg px-3 py-1 text-xs font-semibold transition-colors",
                  viewMode === "cards"
                    ? "bg-white text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t("Cards")}
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={viewMode === "visual"}
                onClick={() => setViewMode("visual")}
                className={cn(
                  "flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors",
                  viewMode === "visual"
                    ? "bg-white text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span>{t("Visual Editor")}</span>
                <span className="rounded bg-brand/10 px-1.5 py-0.5 text-[10px] font-semibold text-brand">
                  {t("Sheet")}
                </span>
              </button>
            </div>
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

          {groups.length === 0 ? (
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
          ) : viewMode === "visual" ? (
            <VisualSheetEditor
              paperTitle={title}
              examName={paper.examName}
              className={paper.className}
              subjectName={paper.subjectName}
              totalMarks={totalMarks}
              groups={groups}
              numbering={numbering}
              placements={placements}
              bengali={bengali}
              editable={editable}
              onChangeTitle={setTitle}
              onUpdatePayload={updateQuestionPayload}
              onOpenQuestionModal={(questionId) => {
                const found = items.find((i) => i.questionId === questionId);
                if (found) {
                  setModal({
                    snapshot: found.snapshot,
                    inPaper: true,
                    marks: found.marks,
                  });
                }
              }}
              onRemoveQuestion={removeQuestion}
              onOpenGroupSettings={(groupKey) => setSettingsKey(groupKey)}
              onOpenPartSettings={(partKey) => setPartDialogKey(partKey)}
            />
          ) : (
            <div className="flex flex-col gap-3">
              {groups.map((group, groupIndex) => {
                if (isPartGroup(group.key)) {
                  if (placements.has(group.key)) return null;
                  return (
                    <section
                      key={group.key}
                      onDragOver={
                        editable
                          ? (event) => handleGroupDragOver(event, group.key)
                          : undefined
                      }
                      onDrop={
                        editable
                          ? (event) => handleGroupDrop(event, group.key)
                          : undefined
                      }
                      className={cn(
                        "flex flex-col gap-2 rounded-2xl",
                        partDropBoundary === group.key &&
                          "ring-2 ring-primary/40",
                      )}
                    >
                      {renderPart(group, groupIndex)}
                    </section>
                  );
                }
                const groupMarks = groupEffectiveMarks(group);
                return (
                  <section
                    key={group.key}
                    onDragOver={
                      editable
                        ? (event) => handleGroupDragOver(event, group.key)
                        : undefined
                    }
                    onDrop={
                      editable
                        ? (event) => handleGroupDrop(event, group.key)
                        : undefined
                    }
                    className={cn(
                      "flex flex-col gap-2 rounded-3xl border border-border/60 bg-surface/40 p-3",
                      partDropBoundary === group.key &&
                        "ring-2 ring-primary/40",
                    )}
                  >
                    <div className="flex flex-col gap-1.5 px-1 sm:flex-row sm:items-center">
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        {editable ? (
                          <span
                            draggable
                            role="button"
                            tabIndex={-1}
                            aria-label={t("Reorder group")}
                            onDragStart={(event) => {
                              dragGroupFrom.current = group.key;
                              event.dataTransfer.effectAllowed = "move";
                              event.dataTransfer.setData("text/plain", group.key);
                            }}
                            onDragEnd={() => {
                              dragGroupFrom.current = null;
                            }}
                            className="shrink-0 cursor-grab touch-none text-muted-foreground/70 active:cursor-grabbing"
                          >
                            <GripVertical className="size-4" />
                          </span>
                        ) : null}
                        {isGroupedGroup(group) ? (
                          <span className="shrink-0 text-sm font-semibold tabular-nums text-muted-foreground">
                            {numbering.group.get(group.key) ?? 0}.
                          </span>
                        ) : null}
                        {isGroupBlock(group.key) ? (
                          <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">
                            {groupHeading(group, bengali)}
                          </h3>
                        ) : editable ? (
                          <PaperGroupHeading
                            value={group.title}
                            placeholder={bengali ? group.labelBn : group.label}
                            ariaLabel={t("Group title")}
                            language={bengali ? "BN" : "EN"}
                            voiceFallbackEnabled={voiceEnabled}
                            onChange={(value) => renameGroup(group.key, value)}
                          />
                        ) : (
                          <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">
                            {groupHeading(group, bengali)}
                          </h3>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center justify-end gap-1.5">
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          {isGroupedGroup(group) ? (
                            groupMarksFormula(group)
                          ) : (
                            <>
                              {t.plural(group.items.length, {
                                one: "{count} question",
                                other: "{count} questions",
                              })}
                              {" · "}
                              {groupMarks} {t("marks")}
                            </>
                          )}
                        </span>
                        {editable ? (
                          <>
                            {isGroupBlock(group.key) ? null : (
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={t("Group settings")}
                                onClick={() => setSettingsKey(group.key)}
                              >
                                <Settings2 />
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={t("Move group up")}
                              disabled={groupIndex === 0}
                              onClick={() => moveGroup(group.key, -1)}
                            >
                              <ChevronUp />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={t("Move group down")}
                              disabled={groupIndex === groups.length - 1}
                              onClick={() => moveGroup(group.key, 1)}
                            >
                              <ChevronDown />
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </div>
                    <ol
                      className={cn(
                        "flex flex-col",
                        isGroupedGroup(group) ? "gap-0" : "gap-2",
                      )}
                    >
                      {group.items.map((item, position) => {
                        const duplicate = duplicateIds.includes(item.questionId);
                        const number = numbering.question.get(item.questionId) ?? 0;
                        const subLabel = numbering.sub.get(item.questionId);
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
                        const partsHere = partsBefore(
                          groups,
                          placements,
                          group.key,
                          item.questionId,
                        );
                        return (
                          <React.Fragment key={item.questionId}>
                            {partsHere.map((part) => (
                              <li key={part.key} className="list-none py-1">
                                {renderPart(
                                  part,
                                  groups.findIndex(
                                    (entry) => entry.key === part.key,
                                  ),
                                )}
                              </li>
                            ))}
                            <li
                              onDragOver={(event) => {
                                handlePartDragOver(event, item.questionId);
                                handleDragOver(event, group.key, position);
                              }}
                              onDrop={(event) =>
                                handlePartDrop(event, item.questionId)
                              }
                              className={cn(
                                "rounded-3xl border bg-card p-3 transition",
                                duplicate ? "border-warning/50" : "border-border/60",
                                partDropQuestion === item.questionId &&
                                  "ring-2 ring-primary/40",
                              )}
                            >
                            <div className="flex flex-wrap items-start gap-2.5">
                              {editable ? (
                                <span
                                  draggable
                                  aria-label={t("Reorder question {number}", {
                                    number,
                                  })}
                                  role="button"
                                  tabIndex={-1}
                                  onDragStart={(event) => {
                                    dragFrom.current = {
                                      groupKey: group.key,
                                      index: position,
                                    };
                                    event.dataTransfer.effectAllowed = "move";
                                    event.dataTransfer.setData(
                                      "text/plain",
                                      String(number),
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
                                {isPassageGroup(group.key)
                                  ? null
                                  : subLabel
                                    ? `(${subLabel})`
                                    : `${number}.`}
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
                                    <div className="mt-2 space-y-1 rounded-2xl bg-surface/60 px-3 py-2 text-xs">
                                      {groupPayload.items.slice(0, 4).map((entry, chip) => (
                                        <div
                                          key={chip}
                                          className="flex min-w-0 items-baseline gap-1.5 text-foreground/90"
                                        >
                                          <span className="shrink-0 font-medium text-muted-foreground tabular-nums">
                                            {bengali
                                              ? toBengaliDigits(chip + 1)
                                              : chip + 1}
                                            .
                                          </span>
                                          <span className="min-w-0 flex-1">
                                            {entry.verticalMath ? (
                                              <span className="inline-flex items-start gap-2">
                                                <VerticalMath
                                                  data={entry.verticalMath}
                                                  compact
                                                />
                                                {entry.answer ? (
                                                  <span className="text-muted-foreground">
                                                    —{" "}
                                                    <MathText
                                                      text={stripHtml(entry.answer)}
                                                    />
                                                  </span>
                                                ) : null}
                                              </span>
                                            ) : (
                                              <span className="line-clamp-1 block">
                                                <MathText
                                                  text={stripHtml(entry.prompt)}
                                                />
                                                {entry.answer ? (
                                                  <span className="ml-1.5 text-muted-foreground">
                                                    —{" "}
                                                    <MathText
                                                      text={stripHtml(entry.answer)}
                                                    />
                                                  </span>
                                                ) : null}
                                              </span>
                                            )}
                                            {entry.writingGrid ? (
                                              <span className="mt-1 block">
                                                <WritingGridView
                                                  data={entry.writingGrid}
                                                  compact
                                                />
                                              </span>
                                            ) : null}
                                            {(() => {
                                              const imgs = [
                                                ...(entry.imageUrls ?? []),
                                                ...(entry.imageUrl &&
                                                !(entry.imageUrls ?? []).includes(
                                                  entry.imageUrl,
                                                )
                                                  ? [entry.imageUrl]
                                                  : []),
                                              ];
                                              if (imgs.length === 0) return null;
                                              return (
                                                <span className="mt-1 flex flex-wrap items-center gap-2">
                                                  {imgs.map((url, imgIdx) => (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img
                                                      key={imgIdx}
                                                      src={url}
                                                      alt=""
                                                      className="h-9 w-auto rounded border border-border/60 bg-white p-0.5 object-contain"
                                                    />
                                                  ))}
                                                </span>
                                              );
                                            })()}
                                          </span>
                                        </div>
                                      ))}
                                      {groupPayload.items.length > 4 ? (
                                        <p className="pl-4 text-[11px] tabular-nums text-muted-foreground">
                                          +{groupPayload.items.length - 4} …
                                        </p>
                                      ) : null}
                                    </div>
                                  </>
                                ) : (
                                  <>
                                    <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                                      <Badge variant="outline">
                                        {item.snapshot.type === "GROUP"
                                          ? item.snapshot.type
                                          : bengali
                                            ? typeLabelFor(item.snapshot, sectionTypes)
                                                .labelBn
                                            : typeLabelFor(item.snapshot, sectionTypes)
                                                .label}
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
                                    <div
                                      onClick={() =>
                                        setModal({
                                          snapshot: item.snapshot,
                                          inPaper: true,
                                          marks: item.marks,
                                        })
                                      }
                                      className="cursor-pointer text-sm leading-relaxed"
                                    >
                                      <QuestionBody
                                        payload={item.snapshot.payload}
                                        showAnswers={false}
                                        language={item.snapshot.language}
                                        showMarks={false}
                                        questionTypeKey={
                                          item.snapshot.questionTypeKey
                                        }
                                        startNumber={number}
                                        compact
                                      />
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
                                      number,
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
                                    {isStimulusMcqPayload(item.snapshot.payload) ? (
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        aria-label={t("Edit stimulus instruction")}
                                        onClick={() => {
                                          if (!isStimulusMcqPayload(item.snapshot.payload)) {
                                            return;
                                          }
                                          const currentPayload = item.snapshot.payload;
                                          const autoText = formatStimulusInstruction(
                                            number,
                                            currentPayload.stimulusMcqs?.length ?? 1,
                                            item.snapshot.language !== "EN",
                                          );
                                          const next = window.prompt(
                                            t("Stimulus instruction (leave blank for automatic numbering):"),
                                            currentPayload.instruction ?? autoText,
                                          );
                                          if (next === null) return;
                                          const trimmed = next.trim();
                                          setItems((prev) =>
                                            prev.map((entry) =>
                                              entry.questionId === item.questionId &&
                                              isStimulusMcqPayload(entry.snapshot.payload)
                                                ? {
                                                    ...entry,
                                                    snapshot: {
                                                      ...entry.snapshot,
                                                      editedInPaper: true,
                                                      capturedAt: new Date().toISOString(),
                                                      payload: {
                                                        ...entry.snapshot.payload,
                                                        instruction:
                                                          trimmed && trimmed !== autoText
                                                            ? trimmed
                                                            : undefined,
                                                      },
                                                    },
                                                  }
                                                : entry,
                                            ),
                                          );
                                        }}
                                      >
                                        <Pencil />
                                        <span className="hidden sm:inline">
                                          {t("Instruction")}
                                        </span>
                                      </Button>
                                    ) : null}
                                    {groupPayload ? (
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        aria-label={t("Edit section {number}", {
                                          number,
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
                                        <span className="hidden sm:inline">
                                          {t("Edit")}
                                        </span>
                                      </Button>
                                    ) : null}
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      aria-label={t("Move question {number} up", {
                                        number,
                                      })}
                                      disabled={position === 0}
                                      onClick={() =>
                                        moveQuestion(group.key, position, -1)
                                      }
                                    >
                                      <ChevronUp />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      aria-label={t("Move question {number} down", {
                                        number,
                                      })}
                                      disabled={position === group.items.length - 1}
                                      onClick={() =>
                                        moveQuestion(group.key, position, 1)
                                      }
                                    >
                                      <ChevronDown />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      aria-label={t("Remove question {number}", {
                                        number,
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
                          </React.Fragment>
                        );
                      })}
                    </ol>
                  </section>
                );
              })}
            </div>
          )}
      </div>
        </>
      )}

      {editable && scan?.enabled && builderTab === "paper" ? (
        <button
          type="button"
          onClick={() => setScanOpen(true)}
          aria-label={t("Scan to Add")}
          className="fixed right-5 bottom-5 z-40 flex size-16 flex-col items-center justify-center gap-0.5 rounded-full bg-brand px-2 text-center text-white shadow-lg transition hover:opacity-95 focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
        >
          <Plus className="size-4" />
          <span className="text-[10px] leading-tight font-semibold">
            {t("Scan to Add")}
          </span>
        </button>
      ) : null}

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
        groups={groups}
      />

      {settingsGroup ? (
        <GroupSettingsDialog
          key={settingsGroup.key}
          open
          onOpenChange={(next) => {
            if (!next) setSettingsKey(null);
          }}
          group={settingsGroup}
          onSave={(settings) => updateGroupSettings(settingsGroup.key, settings)}
        />
      ) : null}

      {partDialogGroup ? (
        <PartSettingsDialog
          key={partDialogGroup.key}
          open
          onOpenChange={(next) => {
            if (!next) setPartDialogKey(null);
          }}
          group={partDialogGroup}
          language={bengali ? "BN" : "EN"}
          voiceFallbackEnabled={voiceEnabled}
          onSave={(settings) => updatePart(partDialogGroup.key, settings)}
          onRemove={() => {
            removePart(partDialogGroup.key);
            setPartDialogKey(null);
          }}
        />
      ) : null}

      <CopyFromSetDialog
        open={copyOpen}
        onOpenChange={setCopyOpen}
        paperId={paper.id}
        sources={finalizedSets}
        currentCount={items.length}
        onCopied={applyCopied}
      />

      {scan?.enabled ? (
        <ScanToPaperDialog
          open={scanOpen}
          onOpenChange={setScanOpen}
          paperId={paper.id}
          paperTitle={paper.title}
          classId={scan.classId}
          className={paper.className}
          classNameBn={scan.classNameBn}
          subjectName={paper.subjectName}
          classSubjectId={scan.classSubjectId}
          configured={scan.configured}
          quota={scan.quota}
          isPrimaryPaper={isPrimaryPaper}
          onFlush={flush}
          onAdded={(nextItems, added) => {
            applyLayout(nextItems, sections);
            for (const item of nextItems) {
              setLiveIds((prev) => new Set(prev).add(item.questionId));
            }
            toast.success(
              t.plural(added, {
                one: "{count} question added to this paper.",
                other: "{count} questions added to this paper.",
              }),
            );
          }}
        />
      ) : null}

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
