"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import { Loader2, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/master/form-fields";
import { Input } from "@/components/ui/input";
import {
  CqPartsEditor,
  newCqPart,
  type CqPartDefaults,
  type CqPartRow,
} from "@/components/questions/cq-parts-editor";
import { GapFillQuestionFields } from "@/components/questions/gap-fill-question-fields";
import { MatchingColumnsFields } from "@/components/questions/matching-columns-fields";
import { SentenceOrderFields } from "@/components/questions/sentence-order-fields";
import { TableCompletionFields } from "@/components/questions/table-completion-fields";
import { PrimarySectionWorkspace } from "@/components/primary/primary-section-workspace";
import { QuestionBody } from "@/components/questions/question-body";
import { McqStatementsEditor } from "@/components/questions/mcq-statements-editor";
import {
  StimulusMcqEditor,
  toStimulusMcqRows,
  type StimulusMcqRow,
} from "@/components/questions/stimulus-mcq-editor";
import { RichTextEditor } from "@/components/questions/rich-text-editor";
import { WrittenQuestionFields } from "@/components/questions/written-question-fields";
import { useT } from "@/i18n/client";
import { emptyActionState } from "@/lib/form-state";
import {
  gapFillCount,
  isGapFillWordsType,
  isMatchingColumnsType,
  isPrimaryLevel,
  isSentenceOrderType,
  isTableCompletionType,
  SHAPE_STORAGE_TYPE,
  TABLE_COMPLETION_DEFAULT_GAPS,
  type QuestionTypeOption,
  type SectionShape,
  type SectionTypeOption,
} from "@/lib/group-kinds";
import {
  uploadQuestionMedia,
  saveGlobalQuestion,
} from "@/lib/question-actions";
import {
  CQ_PART_KEYS,
  MATCHING_COLUMNS_DEFAULT_ROWS,
  MCQ_OPTION_KEYS,
  QUESTION_LANGUAGES,
  SENTENCE_ORDER_DEFAULT,
  QUESTION_STATUS_META,
  isCqPayload,
  isGroupPayload,
  isMcqPayload,
  isStimulusMcqPayload,
  readDraftFromForm,
  sanitizeRichHtml,
  validateQuestionDraft,
  type QuestionLanguageValue,
  type QuestionPayload,
  type QuestionTypeValue,
  type UploadedQuestionMedia,
} from "@/lib/questions";
import { cn } from "@/lib/utils";

export type EditorClass = {
  id: string;
  name: string;
  nameBn: string | null;
  level: number;
};

export type EditorQuestion = {
  id: string;
  type: QuestionTypeValue;
  questionTypeKey: string | null;
  language: QuestionLanguageValue;
  status: keyof typeof QUESTION_STATUS_META;
  marks: number;
  source: string | null;
  payload: QuestionPayload;
  classId: string;
  subjectId: string;
  classSubjectId: string;
  chapterId: string | null;
  lessonId: string | null;
  media: UploadedQuestionMedia[];
};

type SubjectOption = {
  classSubjectId: string;
  id: string;
  name: string;
  nameBn: string | null;
};

type ChapterOption = {
  id: string;
  title: string;
  titleBn: string | null;
  lessons: { id: string; title: string; titleBn: string | null }[];
};

const SELECT_CLASS =
  "h-11 w-full rounded-full border border-transparent bg-surface px-4 text-sm text-foreground outline-none transition focus-visible:border-border focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-50";

const MAX_MEDIA = 12;

function labelFor(title: string, titleBn: string | null) {
  return titleBn && titleBn !== title ? `${titleBn} · ${title}` : title;
}

type EditorTab = "questions" | "primary";

export function QuestionEditor({
  mode,
  question,
  classes,
  sectionTypes,
  initialTab,
  initialSectionId,
}: {
  mode: "create" | "edit";
  question?: EditorQuestion;
  classes: EditorClass[];
  sectionTypes: SectionTypeOption[];
  initialTab?: EditorTab;
  initialSectionId?: string | null;
}) {
  const t = useT();
  const [tab, setTab] = React.useState<EditorTab>(initialTab ?? "questions");
  const [questionTypeKey, setQuestionTypeKey] = React.useState(
    question?.questionTypeKey ?? "",
  );
  const [questionTypes, setQuestionTypes] = React.useState<QuestionTypeOption[]>(
    [],
  );
  const [loadingTypes, setLoadingTypes] = React.useState(false);
  const [language, setLanguage] = React.useState<QuestionLanguageValue>(
    question?.language ?? "BN",
  );
  const [classId, setClassId] = React.useState(question?.classId ?? "");
  const [subjectId, setSubjectId] = React.useState(question?.subjectId ?? "");
  const [classSubjectId, setClassSubjectId] = React.useState(
    question?.classSubjectId ?? "",
  );
  const [chapterId, setChapterId] = React.useState(question?.chapterId ?? "");
  const [lessonId, setLessonId] = React.useState(question?.lessonId ?? "");
  const [subjects, setSubjects] = React.useState<SubjectOption[]>([]);
  const [chapters, setChapters] = React.useState<ChapterOption[]>([]);
  const [loadingSubjects, setLoadingSubjects] = React.useState(false);
  const [loadingChapters, setLoadingChapters] = React.useState(false);
  const [correctIndex, setCorrectIndex] = React.useState(
    question && isMcqPayload(question.payload)
      ? question.payload.correctIndex
      : 0,
  );
  const [mcqMarks, setMcqMarks] = React.useState(
    question?.type === "MCQ" ? question.marks : 1,
  );
  const [stimulusMcqs, setStimulusMcqs] = React.useState<StimulusMcqRow[]>(() =>
    question && isStimulusMcqPayload(question.payload)
      ? toStimulusMcqRows(question.payload.stimulusMcqs)
      : toStimulusMcqRows(),
  );
  const [parts, setParts] = React.useState<CqPartRow[]>(() => {
    if (question && isCqPayload(question.payload)) {
      return question.payload.parts
        .filter((part) => /^[a-z]$/.test(part.key))
        .sort((left, right) => left.key.localeCompare(right.key))
        .map((part) => ({
          key: part.key,
          marks: part.marks,
          kind: part.options && part.options.length >= 2 ? "mcq" : "text",
          correctIndex: part.correctIndex ?? -1,
        }));
    }
    return CQ_PART_KEYS.map((key) => newCqPart(key));
  });
  const [media, setMedia] = React.useState<UploadedQuestionMedia[]>(
    question?.media ?? [],
  );
  const [uploading, setUploading] = React.useState(false);
  const [previewPayload, setPreviewPayload] =
    React.useState<QuestionPayload | null>(null);

  const formRef = React.useRef<HTMLFormElement>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [state, formAction, pending] = React.useActionState(
    saveGlobalQuestion,
    emptyActionState,
  );

  React.useEffect(() => {
    if (state.error) toast.error(t.text(state.error));
  }, [state, t]);

  React.useEffect(() => {
    if (!classId) {
      setSubjects([]);
      return;
    }
    let cancelled = false;
    setLoadingSubjects(true);
    fetch(`/api/master/taxonomy?classId=${encodeURIComponent(classId)}`)
      .then((response) => (response.ok ? response.json() : Promise.reject()))
      .then((data: { subjects?: SubjectOption[] }) => {
        if (!cancelled) setSubjects(data.subjects ?? []);
      })
      .catch(() => {
        if (!cancelled) toast.error(t("Could not load subjects for that class."));
      })
      .finally(() => {
        if (!cancelled) setLoadingSubjects(false);
      });
    return () => {
      cancelled = true;
    };
  }, [classId, t]);

  React.useEffect(() => {
    if (!classSubjectId) {
      setChapters([]);
      setQuestionTypes([]);
      return;
    }
    let cancelled = false;
    setLoadingChapters(true);
    setLoadingTypes(true);
    fetch(
      `/api/master/taxonomy?classSubjectId=${encodeURIComponent(classSubjectId)}`,
    )
      .then((response) => (response.ok ? response.json() : Promise.reject()))
      .then(
        (data: {
          chapters?: ChapterOption[];
          questionTypes?: QuestionTypeOption[];
        }) => {
          if (cancelled) return;
          setChapters(data.chapters ?? []);
          setQuestionTypes(data.questionTypes ?? []);
        },
      )
      .catch(() => {
        if (!cancelled)
          toast.error(t("Could not load chapters for that subject."));
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingChapters(false);
          setLoadingTypes(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [classSubjectId, t]);

  // The stored payload says how a row without a type key prints, so an old
  // question opens on the right kind even before the pair's types load.
  const fallbackShape: SectionShape =
    question?.type === "MCQ"
      ? "mcq"
      : question &&
          isCqPayload(question.payload) &&
          question.payload.tableCompletion
        ? "table_completion"
        : question &&
            isCqPayload(question.payload) &&
            (question.payload.passage ||
              (question.payload.gapAnswers ?? []).length > 0)
          ? "gap_fill"
          : question &&
            isCqPayload(question.payload) &&
            question.payload.matchingColumns
          ? "matching"
          : question &&
            isCqPayload(question.payload) &&
            question.payload.sentenceOrder
          ? "topic"
          : question &&
            isCqPayload(question.payload) &&
            question.payload.parts.length === 1 &&
            !question.payload.stem.trim()
          ? "topic"
          : "parts";

  React.useEffect(() => {
    if (questionTypes.length === 0) return;
    if (questionTypes.some((item) => item.key === questionTypeKey)) return;
    const storedMatchingColumns =
      question &&
      isCqPayload(question.payload) &&
      Boolean(question.payload.matchingColumns);
    const storedSentenceOrder =
      question &&
      isCqPayload(question.payload) &&
      Boolean(question.payload.sentenceOrder);
    const match =
      (storedMatchingColumns
        ? questionTypes.find((item) => isMatchingColumnsType(item))
        : undefined) ??
      (storedSentenceOrder
        ? questionTypes.find((item) => isSentenceOrderType(item))
        : undefined) ??
      questionTypes.find((item) => item.shape === fallbackShape) ??
      questionTypes[0];
    setQuestionTypeKey(match.key);
    if (!question)
      setMcqMarks(match.perItemMarks > 0 ? match.perItemMarks : 1);
  }, [questionTypes, questionTypeKey, fallbackShape, question]);

  const selectedType =
    questionTypes.find((item) => item.key === questionTypeKey) ?? null;
  const shape: SectionShape = selectedType?.shape ?? fallbackShape;
  const type: QuestionTypeValue = SHAPE_STORAGE_TYPE[shape];
  const isGapFill = shape === "gap_fill";
  const gapCount = gapFillCount(selectedType);
  const isGapFillWords = isGapFillWordsType(selectedType);
  const tableDefault =
    question && isCqPayload(question.payload)
      ? question.payload.tableCompletion
      : undefined;
  // Imported Information Transfer questions still store their table as text, so
  // only a stored table payload opens the table editor.
  const isTableCompletion =
    (isTableCompletionType(selectedType) || shape === "table_completion") &&
    (!question || Boolean(tableDefault));
  const matchingDefault =
    question && isCqPayload(question.payload)
      ? question.payload.matchingColumns
      : undefined;
  const isMatchingColumns =
    Boolean(matchingDefault) || isMatchingColumnsType(selectedType);
  const sentenceOrderDefault =
    question && isCqPayload(question.payload)
      ? question.payload.sentenceOrder
      : undefined;
  const isSentenceOrder =
    Boolean(sentenceOrderDefault) || isSentenceOrderType(selectedType);
  const isStimulusMcq =
    shape === "mcq_stimulus" ||
    (question != null && isStimulusMcqPayload(question.payload) && shape === "mcq");
  const isWritten =
    shape !== "mcq" &&
    !isStimulusMcq &&
    shape !== "parts" &&
    !isGapFill &&
    !isTableCompletion &&
    !isMatchingColumns &&
    !isSentenceOrder;
  const writtenPart =
    question && isCqPayload(question.payload) && question.payload.parts.length === 1
      ? question.payload.parts[0]
      : null;

  function changeQuestionType(next: string) {
    setQuestionTypeKey(next);
    const chosen = questionTypes.find((item) => item.key === next);
    if (chosen) setMcqMarks(chosen.perItemMarks > 0 ? chosen.perItemMarks : 1);
  }

  const activeChapter = chapters.find((chapter) => chapter.id === chapterId);
  const totalMarks = parts.reduce((sum, part) => sum + (part.marks || 0), 0);

  const partDefaults = React.useMemo(() => {
    const map = new Map<string, CqPartDefaults>();
    if (question && isCqPayload(question.payload)) {
      for (const part of question.payload.parts) {
        map.set(part.key, {
          text: part.text,
          answer: part.answer ?? "",
          options: part.options ?? [],
          correctIndex: part.correctIndex ?? -1,
        });
      }
    }
    return map;
  }, [question]);

  const explanationDefault =
    question && isMcqPayload(question.payload)
      ? (question.payload.explanation ?? "")
      : "";
  const optionDefaults =
    question && isMcqPayload(question.payload) ? question.payload.options : [];
  const stemDefault =
    question && !isGroupPayload(question.payload) ? question.payload.stem : "";
  const passageDefault =
    question && isCqPayload(question.payload)
      ? (question.payload.passage ?? "")
      : "";
  const gapAnswersDefault =
    question && isCqPayload(question.payload)
      ? (question.payload.gapAnswers ?? [])
      : [];

  function changeClass(next: string) {
    setClassId(next);
    setSubjectId("");
    setClassSubjectId("");
    setChapterId("");
    setLessonId("");
    setChapters([]);
  }

  function changeSubject(next: string) {
    const subject = subjects.find((item) => item.classSubjectId === next);
    setClassSubjectId(next);
    setSubjectId(subject?.id ?? "");
    setChapterId("");
    setLessonId("");
    setChapters([]);
  }

  function changeChapter(next: string) {
    setChapterId(next);
    setLessonId("");
  }

  async function uploadInlineImage(file: File) {
    const data = new FormData();
    data.append("file", file);
    const result = await uploadQuestionMedia(data);
    if (!result.ok) throw new Error(t.text(result.error));
    return result.media.url;
  }

  async function handleUpload(file: File | undefined) {
    if (!file) return;
    if (media.length >= MAX_MEDIA) {
      toast.error(t("You can attach up to {count} images.", { count: MAX_MEDIA }));
      return;
    }
    setUploading(true);
    try {
      const data = new FormData();
      data.append("file", file);
      const result = await uploadQuestionMedia(data);
      if (!result.ok) {
        toast.error(t.text(result.error));
        return;
      }
      setMedia((current) => [...current, result.media]);
      toast.success(t("Image attached."));
    } catch {
      toast.error(t("The image could not be uploaded."));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function handlePreview() {
    const form = formRef.current;
    if (!form) return;
    const result = validateQuestionDraft(readDraftFromForm(new FormData(form)));
    if (!result.ok) {
      toast.error(t.text(result.error));
      return;
    }
    setPreviewPayload(result.payload);
  }

  const meta = question ? QUESTION_STATUS_META[question.status] : null;

  const primaryClasses = classes.filter((item) => isPrimaryLevel(item.level));
  const placeableClasses = classes.filter(
    (item) => !isPrimaryLevel(item.level) || item.id === question?.classId,
  );

  return (
    <div className="flex flex-col gap-4">
      <div
        className="inline-flex w-fit rounded-full bg-surface p-1"
        role="group"
        aria-label={t("Question type")}
      >
        {(
          [
            { value: "questions" as const, label: t("Questions") },
            { value: "primary" as const, label: t("Primary") },
          ] satisfies { value: EditorTab; label: string }[]
        ).map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={tab === option.value}
            onClick={() => setTab(option.value)}
            className={cn(
              "rounded-full px-4 py-2 text-sm transition",
              tab === option.value
                ? "bg-white font-medium text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      {tab === "primary" ? (
        <PrimarySectionWorkspace
          scope="master"
          classes={primaryClasses}
          sectionTypes={sectionTypes}
          taxonomyApi="/api/master/taxonomy"
          initialSectionId={initialSectionId}
          mode={initialSectionId ? "all" : "add"}
        />
      ) : (
    <form
      ref={formRef}
      action={formAction}
      className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start"
    >
      <input type="hidden" name="questionId" value={question?.id ?? ""} />
      <input type="hidden" name="type" value={type} />

      <div className="flex flex-col gap-4">
        {mode === "create" &&
        (!classId || !classSubjectId || (questionTypes.length > 0 && !questionTypeKey)) ? (
          <Card>
            <CardHeader>
              <CardTitle>{t("Select placement first")}</CardTitle>
              <CardDescription>
                {t(
                  "Choose a class, subject, and question type in Placement to load the matching fields.",
                )}
              </CardDescription>
            </CardHeader>
          </Card>
        ) : (
        <>
        <Card>
          <CardHeader>
            <div>
              <CardTitle>{t("Question")}</CardTitle>
              <CardDescription>
                {t("Write the prompt students will see. Use the toolbar for formatting, superscripts and lists.")}
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {isMatchingColumns ? (
              <MatchingColumnsFields
                key={questionTypeKey}
                rowsDefault={matchingDefault?.rows}
                marksDefault={
                  question?.marks ??
                  (selectedType?.perItemMarks ?? 1) *
                    MATCHING_COLUMNS_DEFAULT_ROWS
                }
              />
            ) : isSentenceOrder ? (
              <SentenceOrderFields
                key={questionTypeKey}
                value={sentenceOrderDefault}
                marksDefault={
                  question?.marks ??
                  (selectedType?.perItemMarks ?? 1) * SENTENCE_ORDER_DEFAULT
                }
              />
            ) : isTableCompletion ? (
              <TableCompletionFields
                key={questionTypeKey}
                passageDefault={passageDefault}
                captionDefault={tableDefault?.caption ?? ""}
                tableDefault={tableDefault}
                marksDefault={
                  question?.marks ??
                  (selectedType?.perItemMarks ?? 1) *
                    TABLE_COMPLETION_DEFAULT_GAPS
                }
                answerDefaults={gapAnswersDefault}
                voiceLanguage={language}
                voiceFallbackEnabled
                imageUpload={uploadInlineImage}
              />
            ) : isGapFill ? (
              <GapFillQuestionFields
                key={questionTypeKey}
                passageDefault={passageDefault}
                stemDefault={stemDefault}
                marksDefault={
                  question?.marks ?? (selectedType?.perItemMarks ?? 1) * gapCount
                }
                gapCount={gapCount}
                wordsBox={isGapFillWords}
                answerDefaults={gapAnswersDefault}
                voiceLanguage={language}
                voiceFallbackEnabled
                imageUpload={uploadInlineImage}
              />
            ) : isWritten ? (
              <WrittenQuestionFields
                key={questionTypeKey}
                promptDefault={writtenPart?.text ?? ""}
                marksDefault={writtenPart?.marks ?? selectedType?.perItemMarks ?? 1}
                answerDefault={writtenPart?.answer ?? ""}
                voiceLanguage={language}
                voiceFallbackEnabled
                imageUpload={uploadInlineImage}
              />
            ) : (
              <Field
                label={isStimulusMcq ? t("Stimulus") : t("Question text")}
                hint={t("Type, or tap Voice to dictate in Bangla or English.")}
              >
                <RichTextEditor
                  name="stem"
                  defaultValue={sanitizeRichHtml(stemDefault)}
                  placeholder={
                    isStimulusMcq
                      ? t("Write the stimulus / passage…")
                      : t("Write the question…")
                  }
                  ariaLabel={isStimulusMcq ? t("Stimulus") : t("Question text")}
                  minHeight={150}
                  voiceLanguage={language}
                  imageUpload={uploadInlineImage}
                />
              </Field>
            )}
          </CardContent>
        </Card>

        {isWritten || isGapFill || isMatchingColumns || isSentenceOrder ? null : (
        <Card>
          <CardHeader>
            <CardTitle>
              {isStimulusMcq
                ? t("Stimulus MCQs")
                : shape === "mcq"
                  ? t("Answer options")
                  : t("CQ parts")}
            </CardTitle>
            <CardDescription>
              {isStimulusMcq
                ? t("Add one or more MCQs under this stimulus. Question numbers update automatically in the Question Builder.")
                : shape === "mcq"
                  ? t("All four options are required. Mark the correct one, or leave it unmarked.")
                  : `${t("Add as many parts as the paper has. Total marks appear on the right.")}${
                      totalMarks > 100 ? ` ${t("Marks are capped at 100.")}` : ""
                    }`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isStimulusMcq ? (
              <>
                <StimulusMcqEditor
                  rows={stimulusMcqs}
                  onChange={setStimulusMcqs}
                  language={language}
                  voiceFallbackEnabled
                  imageUpload={uploadInlineImage}
                  instruction={
                    question && isStimulusMcqPayload(question.payload)
                      ? question.payload.instruction
                      : undefined
                  }
                />
                <input
                  type="hidden"
                  name="marks"
                  value={stimulusMcqs.length * (selectedType?.perItemMarks ?? 1)}
                />
              </>
            ) : null}
            <div className={shape === "mcq" && !isStimulusMcq ? "flex flex-col gap-3" : "hidden"}>
              <McqStatementsEditor
                key={question?.id ?? "new"}
                defaultStatements={
                  question && isMcqPayload(question.payload)
                    ? question.payload.statements
                    : undefined
                }
                defaultPrompt={
                  question && isMcqPayload(question.payload)
                    ? question.payload.statementPrompt
                    : undefined
                }
                language={language}
                emitHiddenInput={shape === "mcq" && !isStimulusMcq}
              />
              {MCQ_OPTION_KEYS.map((key, index) => (
                <div key={key} className="flex items-start gap-3">
                  <span className="mt-3 flex size-8 shrink-0 items-center justify-center rounded-full bg-surface text-sm font-medium">
                    {key}
                  </span>
                  <div className="min-w-0 flex-1">
                    <RichTextEditor
                      name={`option_${index}`}
                      defaultValue={sanitizeRichHtml(optionDefaults[index] ?? "")}
                      placeholder={t("Option {key}", { key })}
                      ariaLabel={t("Option {key}", { key })}
                      minHeight={64}
                      voiceLanguage={language}
                      imageUpload={uploadInlineImage}
                    />
                  </div>
                </div>
              ))}

              <div className="mt-2 grid gap-4 sm:grid-cols-2">
                <Field label={t("Correct answer")}>
                  <select
                    name="correctIndex"
                    value={correctIndex}
                    onChange={(event) => {
                      const value = Number.parseInt(event.target.value, 10);
                      setCorrectIndex(Number.isInteger(value) ? value : 0);
                    }}
                    className={SELECT_CLASS}
                  >
                    {MCQ_OPTION_KEYS.map((key, index) => (
                      <option key={key} value={index}>
                        {t("Option {key}", { key })}
                      </option>
                    ))}
                    <option value={-1}>
                      {t("No answer marked (optional)")}
                    </option>
                  </select>
                </Field>
                <Field label={t("Marks")} hint={t("Defaults to 1 mark.")}>
                  <Input
                    type="number"
                    name={shape === "mcq" ? "marks" : "mcq-marks"}
                    min={0.5}
                    max={100}
                    step={0.5}
                    value={mcqMarks}
                    onChange={(event) =>
                      setMcqMarks(Number.parseFloat(event.target.value) || 1)
                    }
                  />
                </Field>
              </div>

              <Field
                label={t("Explanation")}
                hint={t("Optional. Shown with answers in previews and papers.")}
              >
                <RichTextEditor
                  name="explanation"
                  defaultValue={sanitizeRichHtml(explanationDefault)}
                  placeholder={t("Why is this answer correct?")}
                  ariaLabel={t("Explanation")}
                  minHeight={80}
                  voiceLanguage={language}
                  imageUpload={uploadInlineImage}
                />
              </Field>
            </div>

            <div className={shape === "parts" ? "" : "hidden"}>
              <CqPartsEditor
                parts={parts}
                setParts={setParts}
                defaults={partDefaults}
                voiceLanguage={language}
                defaultMarks={selectedType?.perItemMarks ?? question?.marks ?? 1}
                active={shape === "parts"}
                imageUpload={uploadInlineImage}
              />
            </div>
          </CardContent>
        </Card>
        )}
        </>
        )}
      </div>

      <aside className="order-first flex flex-col gap-4 xl:order-last xl:sticky xl:top-6">
        <Card>
          <CardHeader>
            <CardTitle>{t("Placement")}</CardTitle>
            <CardDescription>
              {t("Every global question belongs to one class, subject and lesson bank.")}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Field label={t("Class")}>
              <select
                name="classId"
                required
                value={classId}
                onChange={(event) => changeClass(event.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">{t("Select a class")}</option>
                {placeableClasses.map((item) => (
                  <option key={item.id} value={item.id}>
                    {labelFor(item.name, item.nameBn)}
                  </option>
                ))}
              </select>
            </Field>

            <Field
              label={t("Subject")}
              hint={classId ? undefined : t("Pick a class first.")}
            >
              <select
                name="classSubjectId"
                required
                value={classSubjectId}
                disabled={!classId || loadingSubjects}
                onChange={(event) => changeSubject(event.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">
                  {loadingSubjects ? t("Loading subjects…") : t("Select a subject")}
                </option>
                {subjects.map((item) => (
                  <option key={item.classSubjectId} value={item.classSubjectId}>
                    {labelFor(item.name, item.nameBn)}
                  </option>
                ))}
              </select>
              <input type="hidden" name="subjectId" value={subjectId} />
            </Field>

            <Field
              label={t("Question type")}
              hint={
                classSubjectId ? undefined : t("Pick a class and subject first.")
              }
            >
              <select
                name="questionTypeKey"
                required
                value={questionTypeKey}
                disabled={
                  !classSubjectId || loadingTypes || questionTypes.length === 0
                }
                onChange={(event) => changeQuestionType(event.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">
                  {loadingTypes
                    ? t("Loading question types…")
                    : t("Select a question type")}
                </option>
                {questionTypes.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.labelBn || item.label}
                  </option>
                ))}
              </select>
              {classSubjectId && !loadingTypes && questionTypes.length === 0 ? (
                <p className="mt-1 text-xs text-destructive">
                  {t(
                    "No question types are configured for this class and subject yet. Add them in Question types.",
                  )}
                </p>
              ) : null}
            </Field>

            <Field label={t("Chapter")} hint={t("Optional, but recommended.")}>
              <select
                name="chapterId"
                value={chapterId}
                disabled={!classSubjectId || loadingChapters}
                onChange={(event) => changeChapter(event.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">
                  {loadingChapters ? t("Loading chapters…") : t("No chapter")}
                </option>
                {chapters.map((chapter) => (
                  <option key={chapter.id} value={chapter.id}>
                    {labelFor(chapter.title, chapter.titleBn)}
                  </option>
                ))}
              </select>
            </Field>

            <Field label={t("Lesson")} hint={t("Optional.")}>
              <select
                name="lessonId"
                value={lessonId}
                disabled={!activeChapter}
                onChange={(event) => setLessonId(event.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">{t("No lesson")}</option>
                {(activeChapter?.lessons ?? []).map((lesson) => (
                  <option key={lesson.id} value={lesson.id}>
                    {labelFor(lesson.title, lesson.titleBn)}
                  </option>
                ))}
              </select>
            </Field>

            <Field label={t("Language")}>
              <select
                name="language"
                value={language}
                onChange={(event) =>
                  setLanguage(event.target.value as QuestionLanguageValue)
                }
                className={SELECT_CLASS}
              >
                {QUESTION_LANGUAGES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {t.text(item.label)}
                  </option>
                ))}
              </select>
            </Field>

            <Field label={t("Source")} hint={t("Reference book or board paper. Optional.")}>
              <Input
                name="source"
                defaultValue={question?.source ?? ""}
                maxLength={200}
                placeholder={t("e.g. NCTB 2024, Dhaka Board")}
              />
            </Field>

            {meta ? (
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">{t("Status")}</span>
                <Badge variant={meta.variant}>{t.text(meta.label)}</Badge>
              </div>
            ) : (
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">{t("Status")}</span>
                <Badge variant="muted">{t("Draft")}</Badge>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("Images")}</CardTitle>
            <CardDescription>
              {t("Attach diagrams or scans. Up to {count} images.", { count: MAX_MEDIA })}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {media.length ? (
              <ul className="grid grid-cols-3 gap-2">
                {media.map((item) => (
                  <li
                    key={item.id}
                    className="group relative aspect-square overflow-hidden rounded-2xl bg-surface"
                  >
                    <Image
                      src={item.url}
                      alt={t("Question attachment")}
                      fill
                      sizes="120px"
                      className="object-cover"
                    />
                    <input type="hidden" name="mediaId" value={item.id} />
                    <button
                      type="button"
                      aria-label={t("Remove image")}
                      onClick={() =>
                        setMedia((current) =>
                          current.filter((entry) => entry.id !== item.id),
                        )
                      }
                      className="absolute top-1 right-1 flex size-7 items-center justify-center rounded-full bg-black/60 text-white transition hover:bg-black/80"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("No images attached yet.")}
              </p>
            )}

            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="sr-only"
              onChange={(event) => handleUpload(event.target.files?.[0])}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={uploading || media.length >= MAX_MEDIA}
              onClick={() => fileRef.current?.click()}
            >
              {uploading ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Upload />
              )}
              {uploading ? t("Uploading…") : t("Attach image")}
            </Button>
            <p className="text-xs text-muted-foreground">
              {t("PNG, JPEG, WEBP or GIF up to 10 MB.")}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col gap-3 pt-6">
            {state.error ? (
              <div className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
                {t.text(state.error)}
                {state.duplicateId ? (
                  <>
                    {" "}
                    <Link
                      href={`/master/questions/${state.duplicateId}`}
                      className="font-medium underline underline-offset-2"
                    >
                      {t("Open the existing question")}
                    </Link>
                  </>
                ) : null}
              </div>
            ) : null}
            <Button
              type="submit"
              variant="brand"
              size="lg"
              disabled={
                pending ||
                uploading ||
                (mode === "create" &&
                  (!classId ||
                    !classSubjectId ||
                    (questionTypes.length > 0 && !questionTypeKey)))
              }
            >
              {pending ? <Loader2 className="animate-spin" /> : null}
              {mode === "create" ? t("Save question") : t("Save changes")}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handlePreview}
              disabled={
                pending ||
                (mode === "create" &&
                  (!classId ||
                    !classSubjectId ||
                    (questionTypes.length > 0 && !questionTypeKey)))
              }
            >
              {t("Preview")}
            </Button>
            <Button asChild variant="ghost">
              <Link href="/master/questions">{t("Cancel")}</Link>
            </Button>
          </CardContent>
        </Card>
      </aside>

      <Dialog
        open={previewPayload !== null}
        onOpenChange={(open) => {
          if (!open) setPreviewPayload(null);
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("Question preview")}</DialogTitle>
            <DialogDescription>
              {t("How this question reads with its answers shown.")}
            </DialogDescription>
          </DialogHeader>
          {previewPayload ? (
            <QuestionBody
              payload={previewPayload}
              showAnswers
              language={language}
              questionTypeKey={questionTypeKey}
            />
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="brand"
              onClick={() => setPreviewPayload(null)}
            >
              {t("Close preview")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
      )}
    </div>
  );
}
