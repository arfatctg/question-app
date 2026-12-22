"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Copy, Loader2, Pencil, Plus, Save } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/client";
import { QuestionBody } from "@/components/questions/question-body";
import { McqStatementsEditor } from "@/components/questions/mcq-statements-editor";
import { MatchingColumnsFields } from "@/components/questions/matching-columns-fields";
import { RichTextEditor } from "@/components/questions/rich-text-editor";
import {
  StimulusMcqEditor,
  toStimulusMcqRows,
  type StimulusMcqRow,
} from "@/components/questions/stimulus-mcq-editor";
import { SentenceOrderFields } from "@/components/questions/sentence-order-fields";
import { TableCompletionFields } from "@/components/questions/table-completion-fields";
import {
  GAP_FILL_COUNT,
  GAP_FILL_WORDS_COUNT,
  isGapFillWordsType,
  isMatchingColumnsType,
  isSentenceOrderType,
  isTableCompletionType,
  isWordBoxKey,
  PARTS_OF_SENTENCES_KEY,
  SHAPE_STORAGE_TYPE,
  wordBoxCommaList,
  type QuestionTypeOption,
} from "@/lib/group-kinds";
import { isGapFillGroup } from "@/lib/paper-groups";
import {
  MCQ_OPTION_KEYS,
  QUESTION_LANGUAGES,
  isCqPayload,
  isGroupPayload,
  isMcqPayload,
  isStimulusMcqPayload,
  readDraftFromForm,
  romanOptionKey,
  stripHtml,
  validateQuestionDraft,
} from "@/lib/questions";
import {
  forkQuestionToInstitution,
  saveInstitutionQuestion,
  savePaperItemToLibrary,
} from "@/lib/paper-actions";
import { uploadInstitutionMedia } from "@/lib/tenant-question-actions";
import { instituteQuestionSource } from "@/lib/question-source";
import type { PaperItemEdit, PaperQuestionSnapshot } from "@/lib/paper-types";

type ModalQuestion = {
  snapshot: PaperQuestionSnapshot;
  inPaper: boolean;
  /** The paper row's current marks, so editing starts from what the paper uses. */
  marks: number;
};

export function QuestionModal({
  question,
  paperId,
  inPaper,
  canEditQuestion,
  canEditInPaper,
  canForkQuestion,
  canAdd,
  onClose,
  onAdd,
  onUpdated,
  onPaperEdited,
  onForked,
}: {
  question: ModalQuestion | null;
  paperId: string;
  inPaper: boolean;
  canEditQuestion: boolean;
  canEditInPaper: boolean;
  canForkQuestion: boolean;
  canAdd: boolean;
  onClose: () => void;
  onAdd: (() => void) | null;
  onUpdated: (
    questionId: string,
    patch: {
      payload: PaperQuestionSnapshot["payload"];
      marks: number | null;
      language: PaperQuestionSnapshot["language"];
      version: number;
      fingerprint: string;
      questionTypeKey?: string | null;
    },
  ) => void;
  onPaperEdited: (questionId: string, edit: PaperItemEdit) => void;
  onForked: (sourceId: string, snapshot: PaperQuestionSnapshot) => void;
}) {
  const t = useT();
  const router = useRouter();
  const [mode, setMode] = React.useState<"view" | "edit">("view");
  const [showAnswers, setShowAnswers] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<"save" | "fork" | null>(null);
  const [mcqOverrides, setMcqOverrides] = React.useState<
    Record<string, boolean>
  >({});
  const [questionTypeKey, setQuestionTypeKey] = React.useState("");
  const [questionTypes, setQuestionTypes] = React.useState<
    QuestionTypeOption[]
  >([]);
  const [stimulusMcqs, setStimulusMcqs] = React.useState<StimulusMcqRow[]>(() =>
    toStimulusMcqRows(),
  );

  const questionId = question?.snapshot.questionId;

  React.useEffect(() => {
    setMode("view");
    setShowAnswers(false);
    setError(null);
    setMcqOverrides({});
    setQuestionTypeKey(question?.snapshot.questionTypeKey ?? "");
    setStimulusMcqs(
      question && isStimulusMcqPayload(question.snapshot.payload)
        ? toStimulusMcqRows(question.snapshot.payload.stimulusMcqs)
        : toStimulusMcqRows(),
    );
  }, [questionId, question?.snapshot.questionTypeKey, question]);

  const snapClassId = question?.snapshot.classId ?? "";
  const snapSubjectId = question?.snapshot.subjectId ?? "";
  const snapType = question?.snapshot.type ?? "CQ";

  React.useEffect(() => {
    if (mode !== "edit" || !snapClassId || !snapSubjectId) return;
    let cancelled = false;
    fetch(
      `/api/taxonomy?classId=${encodeURIComponent(snapClassId)}&subjectId=${encodeURIComponent(snapSubjectId)}`,
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { questionTypes?: QuestionTypeOption[] } | null) => {
        if (cancelled || !data) return;
        setQuestionTypes(
          (data.questionTypes ?? []).filter(
            (entry) => SHAPE_STORAGE_TYPE[entry.shape] === snapType,
          ),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [mode, snapClassId, snapSubjectId, snapType]);

  if (!question) return null;

  const { snapshot } = question;
  const payload = snapshot.payload;
  const mcq = isMcqPayload(payload) ? payload : null;
  const cq = isCqPayload(payload) ? payload : null;
  const isMcq = snapshot.type === "MCQ";
  const activeType =
    questionTypes.find((entry) => entry.key === questionTypeKey) ?? null;
  const effectiveKey = questionTypeKey || snapshot.questionTypeKey || "";
  const isStimulusMcq = activeType
    ? activeType.shape === "mcq_stimulus"
    : isStimulusMcqPayload(payload) ||
      effectiveKey.trim().toLowerCase() === "mcq_stimulus";
  const isWordBox =
    isWordBoxKey(effectiveKey) ||
    isGapFillWordsType({ key: effectiveKey, shape: "gap_fill" });
  const tableCompletion = cq?.tableCompletion ?? null;
  const sentenceOrder = cq?.sentenceOrder ?? null;
  const isTableCompletion = activeType
    ? isTableCompletionType(activeType)
    : tableCompletion !== null;
  const isSentenceOrder = activeType
    ? isSentenceOrderType(activeType)
    : sentenceOrder !== null;
  const isMatchingColumns = activeType
    ? isMatchingColumnsType(activeType)
    : cq?.matchingColumns != null;
  const isGapFill = activeType
    ? activeType.shape === "gap_fill"
    : !isTableCompletion &&
      !isSentenceOrder &&
      !isMatchingColumns &&
      cq !== null &&
      (Boolean(cq.passage?.trim()) ||
        (cq.gapAnswers?.length ?? 0) > 0 ||
        isGapFillGroup(snapshot.questionTypeKey ?? ""));
  const gapCount = Math.max(
    isWordBox ? GAP_FILL_WORDS_COUNT : GAP_FILL_COUNT,
    cq?.gapAnswers?.length ?? 0,
  );
  const isPartsOfSentences =
    effectiveKey.trim().toLowerCase() === PARTS_OF_SENTENCES_KEY;
  const storedSource = snapshot.source ?? "";
  // Institutes never see the "AI generated" marker; the full string is kept
  // when the source field is saved unchanged.
  const visibleSource = instituteQuestionSource(storedSource) ?? "";

  async function uploadInlineImage(file: File) {
    const data = new FormData();
    data.append("file", file);
    const result = await uploadInstitutionMedia(data);
    if (!result.ok) throw new Error(t.text(result.error));
    return result.media.url;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!question) return;
    const form = event.currentTarget;
    const draft = readDraftFromForm(new FormData(form));
    setBusy("save");
    setError(null);
    if (canEditInPaper) {
      const validation = validateQuestionDraft(draft);
      setBusy(null);
      if (!validation.ok) {
        setError(t.text(validation.error));
        return;
      }
      onPaperEdited(snapshot.questionId, {
        language: draft.language,
        draft: {
          ...draft,
          questionTypeKey: questionTypeKey || null,
        },
      });
      setMode("view");
      toast.success(t("Question changed in this paper only."));
      return;
    }
    try {
      const result = await saveInstitutionQuestion({
        questionId: snapshot.questionId,
        language: draft.language,
        stem: draft.stem,
        options: draft.options,
        correctIndex: draft.correctIndex,
        explanation: draft.explanation,
        parts: draft.parts,
        marks: draft.marks,
        source: draft.source === visibleSource ? storedSource : draft.source,
        questionTypeKey: questionTypeKey || null,
        passage: draft.passage,
        gapAnswers: draft.gapAnswers,
        tableCompletion: draft.tableCompletion,
        matchingColumns: draft.matchingColumns,
        sentenceOrder: draft.sentenceOrder,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (!result.payload) {
        setError(t("The saved question could not be read."));
        return;
      }
      onUpdated(snapshot.questionId, {
        payload: result.payload,
        marks: result.marks,
        language: result.language,
        version: result.version,
        fingerprint: result.fingerprint,
        questionTypeKey: result.questionTypeKey,
      });
      setMode("view");
      toast.success(
        t("Question updated. Papers keep their saved copy until edited."),
      );
      router.refresh();
    } catch {
      setError(t("Could not save the question. Try again."));
    } finally {
      setBusy(null);
    }
  }

  async function handleSaveToLibrary() {
    setBusy("fork");
    setError(null);
    try {
      if (inPaper) {
        const saved = await savePaperItemToLibrary({
          paperId,
          questionId: snapshot.questionId,
        });
        if (!saved.ok) {
          setError(saved.error);
          return;
        }
        toast.success(
          saved.existed
            ? t("Your library already has this question.")
            : t("Saved to your institution's question bank."),
        );
        router.refresh();
        return;
      }
      const result = await forkQuestionToInstitution(snapshot.questionId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onForked(snapshot.questionId, result.snapshot);
      toast.success(
        result.existed
          ? t("Using your institution's existing copy of this question.")
          : t("Copied to your institution's question bank."),
      );
      router.refresh();
    } catch {
      setError(t("Could not copy the question. Try again."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {t("Question")}
            <Badge variant="outline">
              {snapshot.type === "GROUP"
                ? snapshot.type
                : t(snapshot.type)}
            </Badge>
            {snapshot.institutionId === null ? (
              <Badge variant="brand">{t("Global")}</Badge>
            ) : (
              <Badge variant="muted">{t("Institution")}</Badge>
            )}
            {snapshot.editedInPaper ? (
              <Badge variant="warning">{t("Edited in paper")}</Badge>
            ) : null}
            <span className="text-xs font-normal text-muted-foreground">
              v{snapshot.version}
            </span>
          </DialogTitle>
          <DialogDescription>
            {mode === "edit"
              ? canEditInPaper
                ? t(
                    "Changes stay inside this paper. The question library is not updated.",
                  )
                : t(
                    "Editing the bank question updates new papers. This paper keeps its saved copy until you edit it here.",
                  )
              : t("Preview the full question before adding it.")}
          </DialogDescription>
        </DialogHeader>

        {mode === "view" ? (
          <div className="flex flex-col gap-3">
            <QuestionBody
              payload={payload}
              showAnswers={showAnswers}
              language={snapshot.language}
              marks={snapshot.marks ?? undefined}
              questionTypeKey={snapshot.questionTypeKey}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  className="accent-brand"
                  checked={showAnswers}
                  onChange={(event) => setShowAnswers(event.target.checked)}
                />
                {t("Show answers")}
              </label>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <span>
                  {QUESTION_LANGUAGES.find(
                    (entry) => entry.value === snapshot.language,
                  )?.label ?? snapshot.language}
                </span>
                {visibleSource ? (
                  <>
                    <span aria-hidden>·</span>
                    <span className="max-w-[220px] truncate">
                      {visibleSource}
                    </span>
                  </>
                ) : null}
              </div>
            </div>
          </div>
        ) : (
          <form
            id="question-edit-form"
            onSubmit={handleSubmit}
            className="flex flex-col gap-4"
          >
            {snapshot.questionTypeKey ? (
              <input
                type="hidden"
                name="questionTypeKey"
                value={snapshot.questionTypeKey}
              />
            ) : null}
            <input type="hidden" name="type" value={snapshot.type} />
            {isTableCompletion || isSentenceOrder || isMatchingColumns ? null : canEditInPaper ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="modal-marks" className="text-xs font-medium">
                  {t("Marks in this paper")}
                </label>
                <Input
                  id="modal-marks"
                  name="marks"
                  type="number"
                  min={0.5}
                  max={100}
                  step={0.5}
                  defaultValue={question.marks ?? snapshot.marks ?? 1}
                  className="h-9 w-24"
                />
              </div>
            ) : isMcq || (cq?.parts.length ?? 0) > 0 ? (
              <input type="hidden" name="marks" value={snapshot.marks ?? 1} />
            ) : (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="modal-marks" className="text-xs font-medium">
                  {t("Marks")}
                </label>
                <Input
                  id="modal-marks"
                  name="marks"
                  type="number"
                  min={0.5}
                  max={100}
                  step={0.5}
                  defaultValue={snapshot.marks ?? 1}
                  className="h-9 w-24"
                />
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_140px]">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="modal-language"
                  className="text-xs font-medium"
                >
                  {t("Language")}
                </label>
                <select
                  id="modal-language"
                  name="language"
                  defaultValue={snapshot.language}
                  className="h-9 rounded-xl border border-border bg-background px-3 text-sm"
                >
                  {QUESTION_LANGUAGES.map((entry) => (
                    <option key={entry.value} value={entry.value}>
                      {entry.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="modal-source" className="text-xs font-medium">
                  {t("Source")}
                </label>
                <Input
                  id="modal-source"
                  name="source"
                  defaultValue={visibleSource}
                  maxLength={200}
                  placeholder={t("e.g. Dhaka Board 2025")}
                />
              </div>
            </div>

            {questionTypes.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="modal-type" className="text-xs font-medium">
                  {t("Question type")}
                </label>
                <select
                  id="modal-type"
                  name="questionTypeKey"
                  value={questionTypeKey}
                  onChange={(event) => setQuestionTypeKey(event.target.value)}
                  className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
                >
                  <option value="">{isMcq ? t("MCQ") : t("CQ")}</option>
                  {questionTypes.map((entry) => (
                    <option key={entry.key} value={entry.key}>
                      {entry.labelBn || entry.label}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            {isGapFill ? (
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium">
                  {isWordBox ? t("Words in the box") : t("Text in the box")}
                </span>
                {isWordBox ? (
                  <Textarea
                    name="passage"
                    defaultValue={wordBoxCommaList(stripHtml(cq?.passage ?? ""))}
                    placeholder={t("Write the words separated by commas…")}
                    aria-label={t("Words in the box")}
                    rows={2}
                  />
                ) : (
                  <RichTextEditor
                    name="passage"
                    defaultValue={cq?.passage ?? ""}
                    placeholder={t("Write the reference text…")}
                    minHeight={110}
                    ariaLabel={t("Text in the box")}
                    voiceLanguage={snapshot.language}
                    imageUpload={uploadInlineImage}
                  />
                )}
              </div>
            ) : null}

            {isTableCompletion || isSentenceOrder || isMatchingColumns ? null : (
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium">
                  {isStimulusMcq
                    ? t("Stimulus")
                    : isMcq
                      ? t("Question")
                      : t("Stem")}
                </span>
                <RichTextEditor
                  name="stem"
                  defaultValue={isGroupPayload(payload) ? "" : payload.stem}
                  placeholder={t("Write the question…")}
                  minHeight={110}
                  ariaLabel={t("Question text")}
                  voiceLanguage={snapshot.language}
                  imageUpload={uploadInlineImage}
                />
              </div>
            )}

            {isMcq && isStimulusMcq ? (
              <>
                <StimulusMcqEditor
                  rows={stimulusMcqs}
                  onChange={setStimulusMcqs}
                  language={snapshot.language}
                  imageUpload={uploadInlineImage}
                  instruction={mcq?.instruction}
                />
                <input
                  type="hidden"
                  name="marks"
                  value={stimulusMcqs.length * (activeType?.perItemMarks ?? 1)}
                />
              </>
            ) : isMcq ? (
              <>
                <McqStatementsEditor
                  key={questionId}
                  defaultStatements={mcq?.statements}
                  defaultPrompt={mcq?.statementPrompt}
                  language={snapshot.language}
                />
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium">
                    {t("Options — mark the correct one")}
                  </span>
                  {(mcq?.options ?? []).map((option, index) => (
                    <div key={index} className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="correctIndex"
                        value={index}
                        defaultChecked={
                          (mcq?.correctIndex ?? -1) === index
                        }
                        className="accent-brand"
                        aria-label={t("Mark option {option} correct", {
                          option: MCQ_OPTION_KEYS[index],
                        })}
                      />
                      <span className="w-4 text-xs text-muted-foreground">
                        {MCQ_OPTION_KEYS[index]}
                      </span>
                      <RichTextEditor
                        name={`option_${index}`}
                        defaultValue={option}
                        placeholder={t("Option {option}", {
                          option: MCQ_OPTION_KEYS[index],
                        })}
                        minHeight={52}
                        ariaLabel={t("Option {option}", {
                          option: MCQ_OPTION_KEYS[index],
                        })}
                        voiceLanguage={snapshot.language}
                        imageUpload={uploadInlineImage}
                      />
                    </div>
                  ))}
                  <label className="flex items-center gap-2 text-sm text-muted-foreground">
                    <input
                      type="radio"
                      name="correctIndex"
                      value={-1}
                      defaultChecked={(mcq?.correctIndex ?? -1) < 0}
                      className="accent-brand"
                    />
                    {t("No answer marked (optional)")}
                  </label>
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium">
                    {t("Explanation")}
                  </span>
                  <RichTextEditor
                    name="explanation"
                    defaultValue={mcq?.explanation ?? ""}
                    placeholder={t("Optional explanation")}
                    minHeight={64}
                    ariaLabel={t("Explanation")}
                    voiceLanguage={snapshot.language}
                    imageUpload={uploadInlineImage}
                  />
                </div>
              </>
            ) : isTableCompletion ? (
              <TableCompletionFields
                key={`${questionId}:${questionTypeKey}`}
                passageDefault={cq?.passage ?? ""}
                captionDefault={tableCompletion?.caption ?? ""}
                tableDefault={tableCompletion ?? undefined}
                marksDefault={question.marks ?? snapshot.marks ?? 5}
                answerDefaults={cq?.gapAnswers ?? []}
                voiceLanguage={snapshot.language}
                imageUpload={uploadInlineImage}
              />
            ) : isSentenceOrder ? (
              <SentenceOrderFields
                key={`${questionId}:${questionTypeKey}`}
                value={sentenceOrder ?? undefined}
                marksDefault={question.marks ?? snapshot.marks ?? 8}
              />
            ) : isMatchingColumns ? (
              <MatchingColumnsFields
                key={`${questionId}:${questionTypeKey}`}
                rowsDefault={cq?.matchingColumns?.rows}
                marksDefault={question.marks ?? snapshot.marks ?? 5}
                partsOfSentences={isPartsOfSentences}
              />
            ) : isGapFill ? (
              <details open={cq?.gapAnswers?.some(Boolean) ?? false}>
                <summary className="cursor-pointer text-xs font-medium text-brand">
                  {t("Answers (optional)")}
                </summary>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {Array.from({ length: gapCount }, (_, index) => {
                    const key = String.fromCharCode(97 + index);
                    return (
                      <label key={key} className="flex items-center gap-2">
                        <span className="w-6 shrink-0 text-sm font-medium text-muted-foreground">
                          ({key})
                        </span>
                        <Input
                          name={`gap_answer_${index}`}
                          defaultValue={cq?.gapAnswers?.[index] ?? ""}
                          placeholder={t("Answer for gap ({key})", { key })}
                          aria-label={t("Answer for gap ({key})", { key })}
                        />
                      </label>
                    );
                  })}
                </div>
              </details>
            ) : (
              <div className="flex flex-col gap-3">
                <span className="text-xs font-medium">{t("Parts")}</span>
                {(cq?.parts ?? []).map((part) => {
                  const partIsMcq =
                    mcqOverrides[part.key] ??
                    (part.options?.length ?? 0) >= 2;

                  return (
                    <div
                      key={part.key}
                      className="flex flex-col gap-2 rounded-2xl border border-border/60 p-3"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium">({part.key})</span>
                        <Input
                          name={`part_${part.key}_marks`}
                          type="number"
                          min={0.5}
                          max={100}
                          step={0.5}
                          defaultValue={part.marks}
                          className="h-8 w-20"
                          aria-label={t("Marks for part {part}", {
                            part: part.key,
                          })}
                        />
                        <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                          <input
                            type="checkbox"
                            className="accent-brand"
                            checked={partIsMcq}
                            onChange={(event) =>
                              setMcqOverrides((current) => ({
                                ...current,
                                [part.key]: event.target.checked,
                              }))
                            }
                          />
                          MCQ
                        </label>
                      </div>
                      <RichTextEditor
                        name={`part_${part.key}`}
                        defaultValue={part.text}
                        placeholder={t("Part ({part})", { part: part.key })}
                        minHeight={64}
                        ariaLabel={t("Part {part}", { part: part.key })}
                        voiceLanguage={snapshot.language}
                        imageUpload={uploadInlineImage}
                      />
                      {partIsMcq ? (
                        <>
                          <input
                            type="hidden"
                            name={`part_${part.key}_kind`}
                            value="mcq"
                          />
                          {[0, 1, 2, 3].map((index) => (
                            <div key={index} className="flex items-center gap-2">
                              <span className="w-7 shrink-0 text-xs text-muted-foreground">
                                ({romanOptionKey(index)})
                              </span>
                              <div className="min-w-0 flex-1">
                                <RichTextEditor
                                  name={`part_${part.key}_option_${index}`}
                                  defaultValue={part.options?.[index] ?? ""}
                                  placeholder={t("Option {option}", {
                                    option: romanOptionKey(index),
                                  })}
                                  minHeight={48}
                                  ariaLabel={t(
                                    "Option {option} of part {part}",
                                    {
                                      option: romanOptionKey(index),
                                      part: part.key,
                                    },
                                  )}
                                  voiceLanguage={snapshot.language}
                                  imageUpload={uploadInlineImage}
                                />
                              </div>
                              <input
                                type="radio"
                                name={`part_${part.key}_correctIndex`}
                                value={index}
                                defaultChecked={
                                  (part.correctIndex ?? -1) === index
                                }
                                className="accent-brand"
                                aria-label={t(
                                  "Mark option {option} of part {part} correct",
                                  {
                                    option: romanOptionKey(index),
                                    part: part.key,
                                  },
                                )}
                              />
                            </div>
                          ))}
                        </>
                      ) : (
                        <RichTextEditor
                          name={`part_${part.key}_answer`}
                          defaultValue={part.answer ?? ""}
                          placeholder={t("Optional answer")}
                          minHeight={48}
                          ariaLabel={t("Answer for part {part}", {
                            part: part.key,
                          })}
                          voiceLanguage={snapshot.language}
                          imageUpload={uploadInlineImage}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {error ? (
              <p className="text-xs text-danger" role="alert">
                {error}
              </p>
            ) : null}
          </form>
        )}

        {mode === "view" && error ? (
          <p className="text-xs text-danger" role="alert">
            {error}
          </p>
        ) : null}

        <DialogFooter className="gap-2">
          {mode === "edit" ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setMode("view");
                  setError(null);
                }}
                disabled={busy !== null}
              >
                {t("Cancel")}
              </Button>
              <Button
                type="submit"
                form="question-edit-form"
                variant="brand"
                disabled={busy !== null}
              >
                {busy === "save" ? <Loader2 className="animate-spin" /> : <Save />}
                {t("Save changes")}
              </Button>
            </>
          ) : (
            <>
              {!inPaper && canForkQuestion ? (
                <Button
                  variant="outline"
                  onClick={() => void handleSaveToLibrary()}
                  disabled={busy !== null}
                >
                  {busy === "fork" ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <Copy />
                  )}
                  {t("Save to my library")}
                </Button>
              ) : null}
              {inPaper &&
              (snapshot.institutionId === null || snapshot.editedInPaper) &&
              canForkQuestion ? (
                <Button
                  variant="outline"
                  onClick={() => void handleSaveToLibrary()}
                  disabled={busy !== null}
                >
                  {busy === "fork" ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <Copy />
                  )}
                  {t("Save to my library")}
                </Button>
              ) : null}
              {canEditQuestion || canEditInPaper ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setMode("edit");
                    setError(null);
                  }}
                >
                  <Pencil />
                  {t("Edit")}
                </Button>
              ) : null}
              {inPaper ? (
                <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  {t("In this paper")}
                </span>
              ) : onAdd && canAdd ? (
                <Button variant="brand" onClick={onAdd}>
                  <Plus />
                  {t("Add to paper")}
                </Button>
              ) : null}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
