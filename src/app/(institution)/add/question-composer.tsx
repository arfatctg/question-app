"use client";

import * as React from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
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
  type CqPartRow,
} from "@/components/questions/cq-parts-editor";
import { GapFillQuestionFields } from "@/components/questions/gap-fill-question-fields";
import { MatchingColumnsFields } from "@/components/questions/matching-columns-fields";
import { SentenceOrderFields } from "@/components/questions/sentence-order-fields";
import { QuestionBody } from "@/components/questions/question-body";
import { McqStatementsEditor } from "@/components/questions/mcq-statements-editor";
import {
  StimulusMcqEditor,
  toStimulusMcqRows,
  type StimulusMcqRow,
} from "@/components/questions/stimulus-mcq-editor";
import { TableCompletionFields } from "@/components/questions/table-completion-fields";
import { RichTextEditor } from "@/components/questions/rich-text-editor";
import { WrittenQuestionFields } from "@/components/questions/written-question-fields";
import { useT } from "@/i18n/client";
import { emptyActionState } from "@/lib/form-state";
import {
  gapFillCount,
  isGapFillWordsType,
  isMatchingColumnsType,
  isPartsOfSentencesType,
  isPrimaryLevel,
  isSentenceOrderType,
  isTableCompletionType,
  SHAPE_STORAGE_TYPE,
  TABLE_COMPLETION_DEFAULT_GAPS,
  type QuestionTypeOption,
} from "@/lib/group-kinds";
import {
  CQ_PART_KEYS,
  MATCHING_COLUMNS_DEFAULT_ROWS,
  MCQ_OPTION_KEYS,
  QUESTION_LANGUAGES,
  readDraftFromForm,
  SENTENCE_ORDER_DEFAULT,
  validateQuestionDraft,
  type QuestionLanguageValue,
  type QuestionPayload,
  type QuestionTypeValue,
} from "@/lib/questions";
import {
  createInstitutionQuestion,
  uploadInstitutionMedia,
} from "@/lib/tenant-question-actions";

export type ComposerClass = {
  id: string;
  name: string;
  nameBn: string | null;
  level: number;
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

function labelFor(title: string, titleBn: string | null) {
  return titleBn && titleBn !== title ? `${titleBn} · ${title}` : title;
}

export function QuestionComposer({
  classes,
  voiceEnabled,
  questionUsage,
}: {
  classes: ComposerClass[];
  voiceEnabled: boolean;
  questionUsage: { used: number; limit: number | null };
}) {
  const t = useT();
  // Classes 1–5 write primary sections in the প্রাথমিক tab, not MCQ/CQ rows.
  const placeableClasses = classes.filter((item) => !isPrimaryLevel(item.level));
  const [questionTypeKey, setQuestionTypeKey] = React.useState("");
  const [language, setLanguage] = React.useState<QuestionLanguageValue>("BN");
  const [classId, setClassId] = React.useState("");
  const [subjectId, setSubjectId] = React.useState("");
  const [classSubjectId, setClassSubjectId] = React.useState("");
  const [chapterId, setChapterId] = React.useState("");
  const [lessonId, setLessonId] = React.useState("");
  const [subjects, setSubjects] = React.useState<SubjectOption[]>([]);
  const [chapters, setChapters] = React.useState<ChapterOption[]>([]);
  const [questionTypes, setQuestionTypes] = React.useState<QuestionTypeOption[]>(
    [],
  );
  const [loadingSubjects, setLoadingSubjects] = React.useState(false);
  const [loadingChapters, setLoadingChapters] = React.useState(false);
  const [loadingTypes, setLoadingTypes] = React.useState(false);
  const [correctIndex, setCorrectIndex] = React.useState(0);
  const [mcqMarks, setMcqMarks] = React.useState(1);
  const [parts, setParts] = React.useState<CqPartRow[]>(() =>
    CQ_PART_KEYS.map((key) => newCqPart(key)),
  );
  const [previewPayload, setPreviewPayload] =
    React.useState<QuestionPayload | null>(null);

  const formRef = React.useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = React.useActionState(
    createInstitutionQuestion,
    emptyActionState,
  );

  React.useEffect(() => {
    if (state.error) toast.error(state.error);
  }, [state]);

  React.useEffect(() => {
    if (!classId) {
      setSubjects([]);
      return;
    }
    let cancelled = false;
    setLoadingSubjects(true);
    fetch(`/api/taxonomy?classId=${encodeURIComponent(classId)}`)
      .then((response) => (response.ok ? response.json() : Promise.reject()))
      .then((data: { subjects?: SubjectOption[] }) => {
        if (!cancelled) setSubjects(data.subjects ?? []);
      })
      .catch(() => {
        if (!cancelled)
          toast.error(t("Could not load subjects for that class."));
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
    fetch(`/api/taxonomy?classSubjectId=${encodeURIComponent(classSubjectId)}`)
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

  // Pick the first type once a class and subject are chosen, and keep marks in
  // step with the type's default.
  React.useEffect(() => {
    if (questionTypes.length === 0) {
      if (questionTypeKey) setQuestionTypeKey("");
      return;
    }
    const current = questionTypes.find((item) => item.key === questionTypeKey);
    const chosen = current ?? questionTypes[0];
    if (!current) setQuestionTypeKey(chosen.key);
    setMcqMarks(chosen.perItemMarks > 0 ? chosen.perItemMarks : 1);
  }, [questionTypes, questionTypeKey]);

  const selectedType =
    questionTypes.find((item) => item.key === questionTypeKey) ?? null;
  const shape = selectedType?.shape ?? null;
  const type: QuestionTypeValue = shape ? SHAPE_STORAGE_TYPE[shape] : "MCQ";
  const isGapFill = shape === "gap_fill";
  const gapCount = gapFillCount(selectedType);
  const isGapFillWords = isGapFillWordsType(selectedType);
  const isTableCompletion = isTableCompletionType(selectedType);
  const isMatchingColumns = isMatchingColumnsType(selectedType);
  const isPartsOfSentences = isPartsOfSentencesType(selectedType);
  const isSentenceOrder = isSentenceOrderType(selectedType);
  const isStimulusMcq = shape === "mcq_stimulus";
  const isWritten =
    shape !== null &&
    shape !== "mcq" &&
    !isStimulusMcq &&
    shape !== "parts" &&
    !isGapFill &&
    !isTableCompletion &&
    !isMatchingColumns &&
    !isSentenceOrder;
  const [stimulusMcqs, setStimulusMcqs] = React.useState<StimulusMcqRow[]>(() =>
    toStimulusMcqRows(),
  );

  const activeChapter = chapters.find((chapter) => chapter.id === chapterId);
  const totalMarks = parts.reduce((sum, part) => sum + (part.marks || 0), 0);
  const capacityFull =
    questionUsage.limit !== null && questionUsage.used >= questionUsage.limit;

  function changeClass(next: string) {
    setClassId(next);
    setSubjectId("");
    setClassSubjectId("");
    setChapterId("");
    setLessonId("");
    setChapters([]);
    setQuestionTypes([]);
    setQuestionTypeKey("");
  }

  function changeSubject(next: string) {
    const subject = subjects.find((item) => item.classSubjectId === next);
    setClassSubjectId(next);
    setSubjectId(subject?.id ?? "");
    setChapterId("");
    setLessonId("");
    setChapters([]);
    setQuestionTypes([]);
    setQuestionTypeKey("");
  }

  function changeChapter(next: string) {
    setChapterId(next);
    setLessonId("");
  }

  async function uploadInlineImage(file: File) {
    const data = new FormData();
    data.append("file", file);
    const result = await uploadInstitutionMedia(data);
    if (!result.ok) throw new Error(t.text(result.error));
    return result.media.url;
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

  return (
    <form
      ref={formRef}
      action={formAction}
      className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start"
    >
      <input type="hidden" name="type" value={type} />

      <div className="flex flex-col gap-4">
        {!classId || !classSubjectId || (questionTypes.length > 0 && !questionTypeKey) ? (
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
            <CardTitle>{t("Question")}</CardTitle>
            <CardDescription>
              {t(
                "Write the prompt students will see, or dictate it with the microphone.",
              )}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isMatchingColumns ? (
              <MatchingColumnsFields
                key={questionTypeKey}
                marksDefault={
                  (selectedType?.perItemMarks ?? 1) *
                  MATCHING_COLUMNS_DEFAULT_ROWS
                }
                partsOfSentences={isPartsOfSentences}
              />
            ) : isSentenceOrder ? (
              <SentenceOrderFields
                key={questionTypeKey}
                marksDefault={
                  (selectedType?.perItemMarks ?? 1) * SENTENCE_ORDER_DEFAULT
                }
              />
            ) : isTableCompletion ? (
              <TableCompletionFields
                key={questionTypeKey}
                marksDefault={
                  (selectedType?.perItemMarks ?? 1) *
                  TABLE_COMPLETION_DEFAULT_GAPS
                }
                voiceLanguage={language}
                voiceFallbackEnabled={voiceEnabled}
                imageUpload={uploadInlineImage}
              />
            ) : isGapFill ? (
              <GapFillQuestionFields
                key={questionTypeKey}
                marksDefault={(selectedType?.perItemMarks ?? 1) * gapCount}
                gapCount={gapCount}
                wordsBox={isGapFillWords}
                voiceLanguage={language}
                voiceFallbackEnabled={voiceEnabled}
                imageUpload={uploadInlineImage}
              />
            ) : isWritten ? (
              <WrittenQuestionFields
                key={questionTypeKey}
                marksDefault={selectedType?.perItemMarks ?? 1}
                voiceLanguage={language}
                voiceFallbackEnabled={voiceEnabled}
                imageUpload={uploadInlineImage}
              />
            ) : (
              <Field
                label={isStimulusMcq ? t("Stimulus") : t("Question text")}
                hint={t(
                  "Type, dictate with Voice, or add a picture inside the text.",
                )}
              >
                <RichTextEditor
                  name="stem"
                  placeholder={
                    isStimulusMcq
                      ? t("Write the stimulus / passage…")
                      : t("Write the question…")
                  }
                  ariaLabel={isStimulusMcq ? t("Stimulus") : t("Question text")}
                  minHeight={150}
                  voiceLanguage={language}
                  voiceFallbackEnabled={voiceEnabled}
                  imageUpload={uploadInlineImage}
                />
              </Field>
            )}
          </CardContent>
        </Card>

        {isWritten ||
        isGapFill ||
        isTableCompletion ||
        isMatchingColumns ||
        isSentenceOrder ? null : (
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
                    : t(
                        "Add as many parts as the paper has. Total marks appear on the right.{cap}",
                        {
                          cap:
                            totalMarks > 100
                              ? ` ${t("Marks are capped at 100.")}`
                              : "",
                        },
                      )}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isStimulusMcq ? (
                <>
                  <StimulusMcqEditor
                    rows={stimulusMcqs}
                    onChange={setStimulusMcqs}
                    language={language}
                    voiceFallbackEnabled={voiceEnabled}
                    imageUpload={uploadInlineImage}
                  />
                  <input
                    type="hidden"
                    name="marks"
                    value={stimulusMcqs.length * (selectedType?.perItemMarks ?? 1)}
                  />
                </>
              ) : null}
              <div
                className={
                  shape === "mcq" && !isStimulusMcq
                    ? "flex flex-col gap-3"
                    : "hidden"
                }
              >
                <McqStatementsEditor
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
                        placeholder={t("Option {letter}", { letter: key })}
                        ariaLabel={t("Option {letter}", { letter: key })}
                        minHeight={64}
                        voiceLanguage={language}
                        voiceFallbackEnabled={voiceEnabled}
                        imageUpload={uploadInlineImage}
                      />
                    </div>
                  </div>
                ))}

                <div className="mt-2 grid gap-4 sm:grid-cols-2">
                  <Field
                    label={t("Correct answer")}
                    htmlFor="question-correct-index"
                  >
                    <select
                      id="question-correct-index"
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
                          {t("Option {letter}", { letter: key })}
                        </option>
                      ))}
                      <option value={-1}>
                        {t("No answer marked (optional)")}
                      </option>
                    </select>
                  </Field>
                  <Field
                    label={t("Marks")}
                    htmlFor="question-marks"
                    hint={t("Defaults to 1 mark.")}
                  >
                    <Input
                      id="question-marks"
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
                    placeholder={t("Why is this answer correct?")}
                    ariaLabel={t("Explanation")}
                    minHeight={80}
                    voiceLanguage={language}
                    voiceFallbackEnabled={voiceEnabled}
                    imageUpload={uploadInlineImage}
                  />
                </Field>
              </div>

              <div className={shape === "parts" ? "" : "hidden"}>
                <CqPartsEditor
                  parts={parts}
                  setParts={setParts}
                  voiceLanguage={language}
                  voiceFallbackEnabled={voiceEnabled}
                  defaultMarks={selectedType?.perItemMarks ?? 1}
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

      <aside
        aria-label={t("Question settings")}
        className="order-first flex flex-col gap-4 xl:order-last xl:sticky xl:top-6"
      >
        <Card>
          <CardHeader>
            <CardTitle>{t("Placement")}</CardTitle>
            <CardDescription>
              {t(
                "File this question under one class, subject and chapter in your library.",
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <Field label={t("Class")} htmlFor="question-class">
              <select
                id="question-class"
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
              htmlFor="question-subject"
              hint={classId ? undefined : t("Pick a class first.")}
            >
              <select
                id="question-subject"
                name="classSubjectId"
                required
                value={classSubjectId}
                disabled={!classId || loadingSubjects}
                onChange={(event) => changeSubject(event.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">
                  {loadingSubjects
                    ? t("Loading subjects…")
                    : t("Select a subject")}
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
              htmlFor="question-type"
              hint={
                classSubjectId ? undefined : t("Pick a class and subject first.")
              }
            >
              <select
                id="question-type"
                name="questionTypeKey"
                required
                value={questionTypeKey}
                disabled={
                  !classSubjectId || loadingTypes || questionTypes.length === 0
                }
                onChange={(event) => setQuestionTypeKey(event.target.value)}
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
                    "No question types are configured for this class and subject yet. Ask your administrator to add them.",
                  )}
                </p>
              ) : null}
            </Field>

            <Field
              label={t("Chapter")}
              htmlFor="question-chapter"
              hint={t("Optional, but recommended.")}
            >
              <select
                id="question-chapter"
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

            <Field
              label={t("Lesson")}
              htmlFor="question-lesson"
              hint={t("Optional.")}
            >
              <select
                id="question-lesson"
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

            <Field label={t("Language")} htmlFor="question-language">
              <select
                id="question-language"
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

            <Field
              label={t("Source")}
              hint={t("Reference book or board paper. Optional.")}
            >
              <Input
                name="source"
                maxLength={200}
                placeholder={t("e.g. NCTB 2024, Dhaka Board")}
              />
            </Field>

            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-muted-foreground">{t("Library")}</span>
              <Badge variant={capacityFull ? "danger" : "muted"}>
                {questionUsage.limit === null
                  ? t("{used} questions · unlimited", {
                      used: questionUsage.used,
                    })
                  : t("{used} of {limit} questions", {
                      used: questionUsage.used,
                      limit: questionUsage.limit,
                    })}
              </Badge>
            </div>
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
                      href="/library"
                      className="font-medium underline underline-offset-2"
                    >
                      {t("Open My Library")}
                    </Link>
                  </>
                ) : null}
              </div>
            ) : null}
            <Button
              type="submit"
              variant="brand"
              size="lg"
              disabled={pending || capacityFull || !selectedType}
            >
              {pending ? <Loader2 className="animate-spin" /> : null}
              {t("Add to library")}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handlePreview}
              disabled={
                pending ||
                !classId ||
                !classSubjectId ||
                (questionTypes.length > 0 && !questionTypeKey)
              }
            >
              {t("Preview")}
            </Button>
            <p className="text-center text-xs text-muted-foreground">
              {t("Saved questions are ready to use in papers straight away.")}
            </p>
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
  );
}
