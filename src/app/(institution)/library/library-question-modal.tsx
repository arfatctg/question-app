"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Copy, Loader2, Pencil, Save, Trash2 } from "lucide-react";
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
import { QuestionBody } from "@/components/questions/question-body";
import { McqStatementsEditor } from "@/components/questions/mcq-statements-editor";
import { RichTextEditor } from "@/components/questions/rich-text-editor";
import {
  StimulusMcqEditor,
  toStimulusMcqRows,
  type StimulusMcqRow,
} from "@/components/questions/stimulus-mcq-editor";
import { MatchingColumnsFields } from "@/components/questions/matching-columns-fields";
import { SentenceOrderFields } from "@/components/questions/sentence-order-fields";
import { TableCompletionFields } from "@/components/questions/table-completion-fields";
import {
  MCQ_OPTION_KEYS,
  QUESTION_LANGUAGES,
  QUESTION_STATUS_META,
  isCqPayload,
  isGroupPayload,
  isMcqPayload,
  isStimulusMcqPayload,
  payloadExcerpt,
  readDraftFromForm,
  romanOptionKey,
  stripHtml,
} from "@/lib/questions";
import {
  deleteLibraryQuestion,
  saveLibraryQuestion,
} from "@/lib/library-actions";
import {
  GAP_FILL_COUNT,
  GAP_FILL_WORDS_COUNT,
  isGapFillWordsType,
  isMatchingColumnsType,
  isSentenceOrderType,
  isTableCompletionType,
  PARTS_OF_SENTENCES_KEY,
  SHAPE_STORAGE_TYPE,
  wordBoxCommaList,
  type QuestionTypeOption,
} from "@/lib/group-kinds";
import { uploadInstitutionMedia } from "@/lib/tenant-question-actions";
import { instituteQuestionSource } from "@/lib/question-source";
import { useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n/translate";
import type { LibraryQuestionItem } from "@/lib/library-queries";
import type { QuestionDifficulty } from "@prisma/client";

const DIFFICULTIES = [
  { value: "EASY", key: "Easy" },
  { value: "MEDIUM", key: "Medium" },
  { value: "HARD", key: "Hard" },
] satisfies { value: QuestionDifficulty; key: MessageKey }[];

function difficultyKey(value: QuestionDifficulty | null) {
  return DIFFICULTIES.find((entry) => entry.value === value)?.key ?? null;
}

export function LibraryQuestionModal({
  question,
  canEdit,
  canCreate,
  canDelete,
  trash,
  onClose,
  onSaved,
  onDeleted,
}: {
  question: LibraryQuestionItem | null;
  canEdit: boolean;
  canCreate: boolean;
  canDelete: boolean;
  trash: boolean;
  onClose: () => void;
  onSaved: (item: LibraryQuestionItem) => void;
  onDeleted: (id: string) => void;
}) {
  const router = useRouter();
  const t = useT();
  const [current, setCurrent] = React.useState(question);
  const [mode, setMode] = React.useState<"view" | "edit">("view");
  const [showAnswers, setShowAnswers] = React.useState(false);
  const [banner, setBanner] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<"save" | "delete" | null>(null);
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

  // Only reset when a different question is opened. Re-running on every prop
  // change would clear the "custom copy" banner right after a save.
  const openId = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!question) {
      openId.current = null;
      return;
    }
    if (openId.current === question.id) return;
    openId.current = question.id;
    setCurrent(question);
    setMode("view");
    setShowAnswers(false);
    setBanner(null);
    setError(null);
    setBusy(null);
    setMcqOverrides({});
    setQuestionTypeKey(question.questionTypeKey ?? "");
    setStimulusMcqs(
      isStimulusMcqPayload(question.payload)
        ? toStimulusMcqRows(question.payload.stimulusMcqs)
        : toStimulusMcqRows(),
    );
  }, [question]);

  const currentClassId = current?.classId ?? "";
  const currentSubjectId = current?.subjectId ?? "";
  const currentType = current?.type ?? "CQ";

  React.useEffect(() => {
    if (mode !== "edit" || !currentClassId || !currentSubjectId) return;
    let cancelled = false;
    fetch(
      `/api/taxonomy?classId=${encodeURIComponent(currentClassId)}&subjectId=${encodeURIComponent(currentSubjectId)}`,
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { questionTypes?: QuestionTypeOption[] } | null) => {
        if (cancelled || !data) return;
        setQuestionTypes(
          (data.questionTypes ?? []).filter(
            (entry) => SHAPE_STORAGE_TYPE[entry.shape] === currentType,
          ),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [mode, currentClassId, currentSubjectId, currentType]);

  if (!current) return null;

  const payload = current.payload;
  const mcq = isMcqPayload(payload) ? payload : null;
  const cq = isCqPayload(payload) ? payload : null;
  const isMcq = current.type === "MCQ";
  const activeType =
    questionTypes.find((entry) => entry.key === questionTypeKey) ?? null;
  const isStimulusMcq = activeType
    ? activeType.shape === "mcq_stimulus"
    : isStimulusMcqPayload(payload) ||
      (current.questionTypeKey ?? "") === "mcq_stimulus";
  const tableCompletion = cq?.tableCompletion ?? null;
  const matchingColumns = cq?.matchingColumns ?? null;
  const sentenceOrder = cq?.sentenceOrder ?? null;
  const isTableCompletion = activeType
    ? isTableCompletionType(activeType)
    : tableCompletion !== null;
  const isMatchingColumns = activeType
    ? isMatchingColumnsType(activeType)
    : matchingColumns !== null;
  const isSentenceOrder = activeType
    ? isSentenceOrderType(activeType)
    : sentenceOrder !== null;
  const isGapFill = activeType
    ? activeType.shape === "gap_fill"
    : !isTableCompletion &&
      !isMatchingColumns &&
      !isSentenceOrder &&
      cq !== null &&
      (Boolean(cq.passage?.trim()) || (cq.gapAnswers?.some(Boolean) ?? false));
  const isWordBox = isGapFillWordsType({
    key: questionTypeKey || current.questionTypeKey || "",
    shape: "gap_fill",
  });
  const isPartsOfSentences =
    (questionTypeKey || current.questionTypeKey || "").trim().toLowerCase() ===
    PARTS_OF_SENTENCES_KEY;
  // Never render fewer fields than the question already stores, or saving the
  // form would drop the extra answers.
  const gapCount = Math.max(
    isWordBox ? GAP_FILL_WORDS_COUNT : GAP_FILL_COUNT,
    cq?.gapAnswers?.length ?? 0,
  );
  const status = QUESTION_STATUS_META[current.status];
  const diffKey = difficultyKey(current.difficulty);
  const canEditThis = canEdit && (current.isGlobal ? canCreate : true);
  const cqMarks = cq
    ? cq.parts.reduce((total, part) => total + part.marks, 0)
    : null;
  const storedSource = current.source ?? "";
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
    if (!current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const draft = readDraftFromForm(data);
    const difficultyRaw = String(data.get("difficulty") ?? "").toUpperCase();
    const difficulty: QuestionDifficulty | "" =
      difficultyRaw === "EASY" ||
      difficultyRaw === "MEDIUM" ||
      difficultyRaw === "HARD"
        ? (difficultyRaw as QuestionDifficulty)
        : "";
    const submittedSource =
      draft.source === visibleSource ? storedSource : draft.source;

    setBusy("save");
    setError(null);
    try {
      const result = await saveLibraryQuestion({
        questionId: current.id,
        language: draft.language,
        stem: draft.stem,
        options: draft.options,
        correctIndex: draft.correctIndex,
        explanation: draft.explanation,
        parts: draft.parts,
        marks: draft.marks,
        source: submittedSource,
        difficulty,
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
      const forked = result.forked;
      const next: LibraryQuestionItem = {
        ...current,
        id: result.questionId,
        institutionId: current.institutionId ?? "institution",
        isGlobal: false,
        originQuestionId: current.isGlobal
          ? current.id
          : current.originQuestionId,
        payload: result.payload,
        excerpt: payloadExcerpt(result.payload, 220),
        language: result.language,
        marks: result.marks,
        difficulty: result.difficulty,
        questionTypeKey: result.questionTypeKey,
        version: result.version,
        source:
          submittedSource.trim() || (forked ? "Global bank copy" : null),
        updatedAt: new Date().toISOString(),
      };
      setCurrent(next);
      setMode("view");
      if (forked) {
        setBanner(t("Custom copy — saved to My Library."));
        toast.success(
          result.existed ? t("Custom copy updated.") : t("Custom copy saved."),
        );
      } else {
        toast.success(t("Question updated."));
      }
      onSaved(next);
      router.refresh();
    } catch {
      setError(t("Something went wrong while saving. Try again."));
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete() {
    if (!current) return;
    if (
      !window.confirm(
        t(
          "Move this question to trash? Questions already placed in papers keep their snapshot.",
        ),
      )
    ) {
      return;
    }
    setBusy("delete");
    setError(null);
    try {
      const result = await deleteLibraryQuestion(current.id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success(t("Question moved to trash."));
      onDeleted(current.id);
      router.refresh();
    } catch {
      setError(t("Could not delete the question. Try again."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open={Boolean(question)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            <span>{isMcq ? t("MCQ question") : t("CQ question")}</span>
            <Badge variant={status.variant}>{t.text(status.label)}</Badge>
            {diffKey ? <Badge variant="muted">{t(diffKey)}</Badge> : null}
            {current.isGlobal ? (
              <Badge variant="brand">{t("Global bank")}</Badge>
            ) : current.originQuestionId ? (
              <Badge variant="success">{t("Custom copy")}</Badge>
            ) : null}
          </DialogTitle>
          <DialogDescription>
            {current.className} · {current.subjectName}
            {current.lessonTitle ? ` · ${current.lessonTitle}` : ""}
            {" · "}
            v{current.version}
          </DialogDescription>
        </DialogHeader>

        {banner ? (
          <div className="flex items-center gap-2 rounded-2xl border border-brand/25 bg-brand-50/70 px-4 py-3 text-sm text-brand-800">
            <Copy className="size-4 shrink-0" />
            {banner}
          </div>
        ) : null}

        {mode === "view" ? (
          <div className="flex flex-col gap-4">
            <QuestionBody
              payload={payload}
              showAnswers={showAnswers}
              language={current.language}
              marks={current.marks ?? undefined}
              questionTypeKey={current.questionTypeKey}
            />

            {current.media.length > 0 ? (
              <div className="flex flex-wrap gap-3">
                {current.media.map((media, index) =>
                  media.mimeType.startsWith("image/") ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={index}
                      src={media.url}
                      alt=""
                      className="max-h-48 rounded-2xl border border-border object-contain"
                    />
                  ) : (
                    <a
                      key={index}
                      href={media.url}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-2xl border border-border px-3 py-2 text-xs text-brand underline"
                    >
                      {t("Attachment {number}", { number: index + 1 })}
                    </a>
                  ),
                )}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-surface/70 px-4 py-3 text-xs text-muted-foreground">
              <span>
                {t("Language: {language}", { language: current.language })}
              </span>
              <span>
                {current.marks != null
                  ? `${current.marks} ${t.plural(current.marks, { one: "mark", other: "marks" })}`
                  : cqMarks != null
                    ? `${cqMarks} ${t.plural(cqMarks, { one: "mark", other: "marks" })}`
                    : t("No marks set")}
              </span>
              <span>
                {t.plural(current.paperCount, {
                  one: "Used in {count} paper",
                  other: "Used in {count} papers",
                })}
              </span>
              {visibleSource ? (
                <span>{t("Source: {source}", { source: visibleSource })}</span>
              ) : null}
              {current.createdByName ? (
                <span>
                  {t("Created by {name}", { name: current.createdByName })}
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowAnswers((value) => !value)}
              >
                {showAnswers ? t("Hide answers") : t("Show answers")}
              </Button>
            </div>
          </div>
        ) : (
          <form
            id="library-edit-form"
            onSubmit={handleSubmit}
            className="flex flex-col gap-4"
          >
            <input type="hidden" name="type" value={current.type} />
            {isTableCompletion || isMatchingColumns || isSentenceOrder ? null : (
              <input
                type="hidden"
                name="marks"
                value={current.marks ?? ""}
              />
            )}

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="library-language" className="text-xs font-medium">
                  {t("Language")}
                </label>
                <select
                  id="library-language"
                  name="language"
                  defaultValue={current.language}
                  className="h-10 rounded-xl border border-border bg-white px-3 text-sm"
                >
                  {QUESTION_LANGUAGES.map((entry) => (
                    <option key={entry.value} value={entry.value}>
                      {t.text(entry.label)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="library-difficulty"
                  className="text-xs font-medium"
                >
                  {t("Difficulty")}
                </label>
                <select
                  id="library-difficulty"
                  name="difficulty"
                  defaultValue={current.difficulty ?? ""}
                  className="h-10 rounded-xl border border-border bg-white px-3 text-sm"
                >
                  <option value="">{t("Not set")}</option>
                  {DIFFICULTIES.map((entry) => (
                    <option key={entry.value} value={entry.value}>
                      {t(entry.key)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="library-source" className="text-xs font-medium">
                  {t("Source")}
                </label>
                <Input
                  id="library-source"
                  name="source"
                  defaultValue={visibleSource}
                  maxLength={200}
                  placeholder={t("e.g. Dhaka Board 2025")}
                />
              </div>
            </div>

            {questionTypes.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="library-type" className="text-xs font-medium">
                  {t("Question type")}
                </label>
                <select
                  id="library-type"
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

            {current.paperCount > 0 ? (
              <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                {t.plural(current.paperCount, {
                  one: "This question is used in {count} paper",
                  other: "This question is used in {count} papers",
                })}{" "}
                {t(
                  "Finalized papers keep their snapshot, so printed papers will not change.",
                )}
              </p>
            ) : null}

            {current.isGlobal ? (
              <p className="rounded-2xl border border-brand/20 bg-brand-50/60 px-4 py-3 text-xs text-brand-800">
                {t(
                  "Saving creates an institution-owned copy. The global question stays unchanged.",
                )}
              </p>
            ) : null}

            {isMatchingColumns ? (
              <MatchingColumnsFields
                key={`${current.id}:${questionTypeKey}`}
                rowsDefault={matchingColumns?.rows}
                marksDefault={current.marks ?? 5}
                partsOfSentences={isPartsOfSentences}
              />
            ) : isTableCompletion ? (
              <TableCompletionFields
                key={`${current.id}:${questionTypeKey}`}
                passageDefault={cq?.passage ?? ""}
                captionDefault={tableCompletion?.caption ?? ""}
                tableDefault={tableCompletion ?? undefined}
                marksDefault={current.marks ?? 5}
                answerDefaults={cq?.gapAnswers ?? []}
                voiceLanguage={current.language}
                imageUpload={uploadInlineImage}
              />
            ) : isSentenceOrder ? (
              <SentenceOrderFields
                key={`${current.id}:${questionTypeKey}`}
                value={sentenceOrder ?? undefined}
                marksDefault={current.marks ?? 8}
              />
            ) : (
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
                  voiceLanguage={current.language}
                  imageUpload={uploadInlineImage}
                />
              </div>
            )}

            {isMcq && isStimulusMcq ? (
              <StimulusMcqEditor
                rows={stimulusMcqs}
                onChange={setStimulusMcqs}
                language={current.language}
                imageUpload={uploadInlineImage}
                instruction={mcq?.instruction}
              />
            ) : isMcq ? (
              <>
                <McqStatementsEditor
                  key={current.id}
                  defaultStatements={mcq?.statements}
                  defaultPrompt={mcq?.statementPrompt}
                  language={current.language}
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
                        defaultChecked={(mcq?.correctIndex ?? -1) === index}
                        className="accent-brand"
                        aria-label={t("Mark option {letter} correct", {
                          letter: MCQ_OPTION_KEYS[index],
                        })}
                      />
                      <span className="w-4 text-xs text-muted-foreground">
                        {MCQ_OPTION_KEYS[index]}
                      </span>
                      <RichTextEditor
                        name={`option_${index}`}
                        defaultValue={option}
                        placeholder={t("Option {letter}", {
                          letter: MCQ_OPTION_KEYS[index],
                        })}
                        minHeight={52}
                        ariaLabel={t("Option {letter}", {
                          letter: MCQ_OPTION_KEYS[index],
                        })}
                        voiceLanguage={current.language}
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
                    voiceLanguage={current.language}
                    imageUpload={uploadInlineImage}
                  />
                </div>
              </>
            ) : isTableCompletion || isMatchingColumns || isSentenceOrder ? null : (
              <div className="flex flex-col gap-3">
                {isGapFill ? (
                  <div className="flex flex-col gap-3 rounded-2xl border border-border/60 p-3">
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
                          ariaLabel={t("Text in the box")}
                          minHeight={110}
                          voiceLanguage={current.language}
                          imageUpload={uploadInlineImage}
                        />
                      )}
                    </div>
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
                  </div>
                ) : null}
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
                        voiceLanguage={current.language}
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
                                  placeholder={t("Option {letter}", {
                                    letter: romanOptionKey(index),
                                  })}
                                  minHeight={48}
                                  ariaLabel={t(
                                    "Option {letter} of part {part}",
                                    {
                                      letter: romanOptionKey(index),
                                      part: part.key,
                                    },
                                  )}
                                  voiceLanguage={current.language}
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
                                  "Mark option {letter} of part {part} correct",
                                  {
                                    letter: romanOptionKey(index),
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
                          voiceLanguage={current.language}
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
                form="library-edit-form"
                variant="brand"
                disabled={busy !== null}
              >
                {busy === "save" ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Save />
                )}
                {t("Save changes")}
              </Button>
            </>
          ) : (
            <>
              {!trash && canDelete && !current.isGlobal ? (
                <Button
                  variant="ghost"
                  className="text-danger hover:text-danger"
                  onClick={() => void handleDelete()}
                  disabled={busy !== null}
                >
                  {busy === "delete" ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <Trash2 />
                  )}
                  {t("Delete")}
                </Button>
              ) : null}
              <Button variant="outline" onClick={onClose}>
                {t("Close")}
              </Button>
              {!trash && canEditThis ? (
                <Button
                  variant="brand"
                  onClick={() => {
                    setMode("edit");
                    setError(null);
                  }}
                >
                  <Pencil />
                  {t("Edit")}
                </Button>
              ) : null}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
