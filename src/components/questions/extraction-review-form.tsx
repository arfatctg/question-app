"use client";

import * as React from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FilePlus2,
  Loader2,
  Pencil,
  Plus,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { Field } from "@/components/master/form-fields";
import { AddToPaperDialog } from "@/components/papers/add-to-paper-dialog";
import { QuestionBody } from "@/components/questions/question-body";
import { McqStatementsEditor } from "@/components/questions/mcq-statements-editor";
import { RichTextEditor } from "@/components/questions/rich-text-editor";
import {
  fromStimulusMcqRows,
  StimulusMcqEditor,
  toStimulusMcqRows,
  type StimulusMcqRow,
} from "@/components/questions/stimulus-mcq-editor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { MathText } from "@/components/ui/math-text";
import { useT } from "@/i18n/client";
import type {
  ExtractedQuestion,
  ExtractionQuestionEdit,
  ExtractionTypeHint,
} from "@/lib/ai/extract";
import {
  GAP_FILL_COUNT,
  GAP_FILL_WORDS_COUNT,
  isGapFillWordsType,
  isMatchingColumnsType,
  isSentenceOrderType,
  isTableCompletionType,
  PARTS_OF_SENTENCES_KEY,
  SHAPE_STORAGE_TYPE,
  type SectionShape,
} from "@/lib/group-kinds";
import type { ActionState } from "@/lib/form-state";
import {
  cqPartKey,
  questionDifficultyLabel,
  normalizeTableRow,
  romanOptionKey,
  TABLE_COMPLETION_MAX_COLUMNS,
  TABLE_COMPLETION_MAX_ROWS,
  type CqPayload,
  type MatchingColumns,
  type QuestionDraft,
  type SentenceOrder,
  type TableCell,
  type TableCompletion,
} from "@/lib/questions";
import { cn } from "@/lib/utils";

const SELECT_CLASS =
  "h-11 w-full rounded-full border border-transparent bg-surface px-4 text-sm text-foreground outline-none transition focus-visible:border-border focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-50";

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

type Placement = { chapterId: string; lessonId: string };

const LANGUAGE_LABEL = { BN: "Bangla", EN: "English", MIXED: "Mixed" } as const;

function labelFor(title: string, titleBn: string | null) {
  return titleBn && titleBn !== title ? `${titleBn} · ${title}` : title;
}

function plain(value: string) {
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

/** Uploaded pictures inside a stem, for the review thumbnail strip. */
function stemPictures(html: string) {
  const urls: string[] = [];
  const tag = /<img\b[^>]*\bsrc=["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = tag.exec(html))) {
    const src = match[1];
    if (src.startsWith("/uploads/questions/") && !src.includes("..")) {
      urls.push(src);
    }
    if (urls.length >= 4) break;
  }
  return urls;
}

export type CommitAction = (
  state: ActionState,
  formData: FormData,
) => Promise<ActionState>;

export type AnswerAction = (
  jobId: string,
  questionId: string,
  correctIndex: number,
) => Promise<ActionState>;

export type UpdateAction = (
  jobId: string,
  questionId: string,
  edit: ExtractionQuestionEdit,
) => Promise<ActionState>;

/** Stores one picture and returns the URL the inline editor should insert. */
export type ReviewImageUpload = (
  file: File,
) => Promise<{ ok: true; url: string } | { ok: false; error: string }>;

/** The answer is optional; this only flags a card the reviewer could complete. */
function needsAnswer(question: ExtractedQuestion) {
  return (
    !question.questionId &&
    question.draft.type === "MCQ" &&
    question.draft.correctIndex < 0
  );
}

export function ExtractionReviewForm({
  jobId,
  questions,
  classes,
  alreadyCommitted,
  commit,
  setAnswer,
  updateQuestion,
  taxonomyUrl,
  questionLinkBase,
  submitTarget = "bank",
  initialTaxonomy,
  editableTypes = ["CQ"],
  canPublish = false,
  perQuestionPlacement = false,
  paperPlacement = false,
  uploadImage,
  typeLabels = {},
  types = [],
  directPaper,
}: {
  jobId: string;
  questions: ExtractedQuestion[];
  classes: { id: string; name: string; nameBn: string }[];
  alreadyCommitted: boolean;
  commit: CommitAction;
  setAnswer: AnswerAction;
  updateQuestion: UpdateAction;
  taxonomyUrl: string;
  questionLinkBase?: string;
  submitTarget?: "bank" | "library";
  /** The generation picker already chose these; seeding them avoids a re-pick. */
  initialTaxonomy?: {
    classId: string;
    classSubjectId: string;
    chapterId?: string | null;
    lessonId?: string | null;
  };
  editableTypes?: ("CQ" | "MCQ")[];
  /** Master users with the publish permission may publish instead of drafting. */
  canPublish?: boolean;
  /** Curriculum runs: each question keeps the chapter it was generated from. */
  perQuestionPlacement?: boolean;
  /** Tenant scans: the ticked questions can be sent straight into a paper. */
  paperPlacement?: boolean;
  /** Enables the Insert image button inside the edit dialog. */
  uploadImage?: ReviewImageUpload;
  /** Shows each question's registry type instead of the bare CQ/MCQ badge. */
  typeLabels?: Record<string, string>;
  /** Full type hints with shapes so changing type updates the edit layout. */
  types?: ExtractionTypeHint[];
  /** When opened inside Paper Builder, sends checked questions straight to this paper. */
  directPaper?: {
    paperId: string;
    paperTitle: string;
    onAddToPaper: (input: {
      questionIds: string[];
      classId: string;
      classSubjectId: string;
      placements?: Record<string, Placement>;
      addToLibrary: boolean;
    }) => Promise<{ ok: true; added: number } | { ok: false; error: string }>;
  };
}) {
  const t = useT();
  const imageUpload = React.useMemo(
    () =>
      uploadImage
        ? async (file: File) => {
            const result = await uploadImage(file);
            if (!result.ok) throw new Error(result.error);
            return result.url;
          }
        : undefined,
    [uploadImage],
  );
  const [state, formAction] = React.useActionState(commit, {
    error: undefined,
    success: undefined,
  } satisfies ActionState);

  const [classId, setClassId] = React.useState(initialTaxonomy?.classId ?? "");
  const [classSubjectId, setClassSubjectId] = React.useState(
    initialTaxonomy?.classSubjectId ?? "",
  );
  const [chapterId, setChapterId] = React.useState(
    initialTaxonomy?.chapterId ?? "",
  );
  const [lessonId, setLessonId] = React.useState(
    initialTaxonomy?.lessonId ?? "",
  );
  const [placement, setPlacement] = React.useState<Record<string, Placement>>(
    () => {
      if (!perQuestionPlacement) return {};
      const seeded: Record<string, Placement> = {};
      for (const question of questions) {
        const chapter = question.chapterId ?? initialTaxonomy?.chapterId ?? "";
        seeded[question.id] = {
          chapterId: chapter,
          lessonId: question.chapterId
            ? (question.lessonId ?? "")
            : (initialTaxonomy?.lessonId ?? ""),
        };
      }
      return seeded;
    },
  );
  const [publish, setPublish] = React.useState(false);
  const [subjects, setSubjects] = React.useState<SubjectOption[]>([]);
  const [chapters, setChapters] = React.useState<ChapterOption[]>([]);
  const [loadingSubjects, setLoadingSubjects] = React.useState(false);
  const [loadingChapters, setLoadingChapters] = React.useState(false);

  const router = useRouter();
  const [answers, setAnswers] = React.useState<Record<string, number>>({});
  const [savingId, setSavingId] = React.useState<string | null>(null);
  const [answerError, setAnswerError] = React.useState<string | null>(null);
  const [paperOpen, setPaperOpen] = React.useState(false);
  const [directLibrary, setDirectLibrary] = React.useState(false);
  const [directBusy, setDirectBusy] = React.useState(false);
  const [directError, setDirectError] = React.useState<string | null>(null);

  const answerFor = (question: ExtractedQuestion) =>
    answers[question.id] ?? question.draft.correctIndex;

  const readyFor = (question: ExtractedQuestion) =>
    !question.questionId && question.valid;

  const ready = questions.filter(readyFor);
  const unmarked = questions.filter(
    (question) => needsAnswer(question) && answerFor(question) < 0,
  );

  const [selected, setSelected] = React.useState<Set<string>>(
    () => new Set(ready.map((question) => question.id)),
  );

  React.useEffect(() => {
    if (!classId) {
      setSubjects([]);
      return;
    }
    let cancelled = false;
    setLoadingSubjects(true);
    fetch(`${taxonomyUrl}?classId=${encodeURIComponent(classId)}`)
      .then((response) => (response.ok ? response.json() : Promise.reject()))
      .then((data: { subjects?: SubjectOption[] }) => {
        if (!cancelled) setSubjects(data.subjects ?? []);
      })
      .catch(() => {
        if (!cancelled) setSubjects([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingSubjects(false);
      });
    return () => {
      cancelled = true;
    };
  }, [classId, taxonomyUrl]);

  React.useEffect(() => {
    if (!classSubjectId) {
      setChapters([]);
      return;
    }
    let cancelled = false;
    setLoadingChapters(true);
    fetch(`${taxonomyUrl}?classSubjectId=${encodeURIComponent(classSubjectId)}`)
      .then((response) => (response.ok ? response.json() : Promise.reject()))
      .then((data: { chapters?: ChapterOption[] }) => {
        if (!cancelled) setChapters(data.chapters ?? []);
      })
      .catch(() => {
        if (!cancelled) setChapters([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingChapters(false);
      });
    return () => {
      cancelled = true;
    };
  }, [classSubjectId, taxonomyUrl]);

  const activeChapter = chapters.find((chapter) => chapter.id === chapterId);
  const allSelected = ready.length > 0 && selected.size === ready.length;

  function changeClass(next: string) {
    setClassId(next);
    setSubjects([]);
    setClassSubjectId("");
    setChapterId("");
    setLessonId("");
    setChapters([]);
    setPlacement({});
  }

  function changeSubject(next: string) {
    setClassSubjectId(next);
    setChapterId("");
    setLessonId("");
    setChapters([]);
    setPlacement({});
  }

  function changeChapter(next: string) {
    setChapterId(next);
    setLessonId("");
  }

  function patchPlacement(questionId: string, patch: Partial<Placement>) {
    setPlacement((current) => ({
      ...current,
      [questionId]: {
        chapterId: current[questionId]?.chapterId ?? "",
        lessonId: current[questionId]?.lessonId ?? "",
        ...patch,
      },
    }));
  }

  function applyChapterToAll(next: string) {
    setPlacement(
      Object.fromEntries(
        questions.map((question) => [
          question.id,
          { chapterId: next, lessonId: "" },
        ]),
      ),
    );
  }

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(ready.map((question) => question.id)));
  }

  function chooseAnswer(question: ExtractedQuestion, index: number) {
    setAnswerError(null);
    setAnswers((current) => ({ ...current, [question.id]: index }));
    setSavingId(question.id);

    React.startTransition(async () => {
      const result = await setAnswer(jobId, question.id, index);
      setSavingId(null);

      if (result.error) {
        setAnswerError(result.error);
        setAnswers((current) => {
          const next = { ...current };
          delete next[question.id];
          return next;
        });
        return;
      }

      setSelected((current) => new Set(current).add(question.id));
      router.refresh();
    });
  }

  return (
    <>
    <form
      action={formAction}
      className={cn(
        "grid gap-5",
        !alreadyCommitted && "xl:grid-cols-[minmax(0,1fr)_320px]",
      )}
    >
      <div className="flex flex-col gap-4">
        {state.error ? (
          <p
            role="alert"
            className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            {t.text(state.error)}
          </p>
        ) : null}

        {answerError ? (
          <p
            role="alert"
            className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            {t.text(answerError)}
          </p>
        ) : null}

        {ready.length === 0 && !alreadyCommitted ? (
          <div className="rounded-2xl bg-surface px-4 py-3 text-sm">
            <p className="text-muted-foreground">
              {t(
                "None of the extracted questions are complete enough to add. Try a clearer photo or scan, or type the questions in by hand.",
              )}
            </p>
          </div>
        ) : null}

        {ready.length > 0 && unmarked.length > 0 && !alreadyCommitted ? (
          <div className="rounded-2xl bg-surface px-4 py-3 text-sm text-muted-foreground">
            {unmarked.length === 1
              ? t(
                  "{count} question has no marked answer. You can mark it on its card, or add it unmarked and fill it in later.",
                  { count: unmarked.length },
                )
              : t(
                  "{count} questions have no marked answer. You can mark them on their cards, or add them unmarked and fill them in later.",
                  { count: unmarked.length },
                )}
          </div>
        ) : null}

        {ready.length > 0 && !alreadyCommitted ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {ready.length === 1
                ? t("{selected} of {total} ready question selected", {
                    selected: selected.size,
                    total: ready.length,
                  })
                : t("{selected} of {total} ready questions selected", {
                    selected: selected.size,
                    total: ready.length,
                  })}
            </p>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={toggleAll}
                className="size-4 accent-[var(--brand)]"
              />
              {t("Select all ready")}
            </label>
          </div>
        ) : null}

        <div className="flex flex-col gap-3">
          {questions.map((question) => (
            <QuestionCard
              key={question.id}
              question={question}
              checked={selected.has(question.id)}
              onToggle={() => toggle(question.id)}
              locked={alreadyCommitted}
              questionLinkBase={questionLinkBase}
              editable={editableTypes.includes(question.draft.type)}
              ready={readyFor(question)}
              answerIndex={answerFor(question)}
              fixable={needsAnswer(question)}
              markedByReviewer={answers[question.id] !== undefined}
              saving={savingId === question.id}
              placement={
                perQuestionPlacement
                  ? (placement[question.id] ?? {
                      chapterId: "",
                      lessonId: "",
                    })
                  : undefined
              }
              chapterOptions={perQuestionPlacement ? chapters : undefined}
              onPlacementChange={(patch) => patchPlacement(question.id, patch)}
              onChoose={(index) => chooseAnswer(question, index)}
              onSaveEdit={(edit) => updateQuestion(jobId, question.id, edit)}
              imageUpload={imageUpload}
              typeLabels={typeLabels}
              types={types}
              onSaved={() =>
                setSelected((current) => new Set(current).add(question.id))
              }
            />
          ))}
        </div>
      </div>

      {alreadyCommitted ? null : (
        <aside className="flex h-fit flex-col gap-4 xl:sticky xl:top-6">
          <Card>
            <CardHeader>
              <CardTitle>{t("Placement")}</CardTitle>
              <CardDescription>
                {perQuestionPlacement
                  ? t(
                      "Each question keeps the chapter it came from. Pick a class and subject, then change any question's chapter on its card.",
                    )
                  : t(
                      "Every question in this run is added to the same class, subject and chapter bank.",
                    )}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <input type="hidden" name="jobId" value={jobId} />

              <Field label={t("Class")}>
                <select
                  name="classId"
                  required
                  value={classId}
                  onChange={(event) => changeClass(event.target.value)}
                  className={SELECT_CLASS}
                >
                  <option value="">{t("Select a class")}</option>
                  {classes.map((item) => (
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
              </Field>

              {perQuestionPlacement ? (
                <Field
                  label={t("Apply a chapter to every question")}
                  hint={t("Overwrites the chapter on each card.")}
                >
                  <select
                    value=""
                    disabled={!classSubjectId || loadingChapters}
                    onChange={(event) => {
                      if (event.target.value) {
                        applyChapterToAll(event.target.value);
                      }
                    }}
                    className={SELECT_CLASS}
                  >
                    <option value="">
                      {loadingChapters
                        ? t("Loading chapters…")
                        : t("Choose a chapter for all…")}
                    </option>
                    {chapters.map((chapter) => (
                      <option key={chapter.id} value={chapter.id}>
                        {labelFor(chapter.title, chapter.titleBn)}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : (
                <>
                  <Field
                    label={t("Chapter")}
                    hint={t("Optional, but recommended.")}
                  >
                    <select
                      name="chapterId"
                      value={chapterId}
                      disabled={!classSubjectId || loadingChapters}
                      onChange={(event) => changeChapter(event.target.value)}
                      className={SELECT_CLASS}
                    >
                      <option value="">
                        {loadingChapters
                          ? t("Loading chapters…")
                          : t("No chapter")}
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
                </>
              )}

              {canPublish ? (
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="publish"
                    value="on"
                    checked={publish}
                    onChange={(event) => setPublish(event.target.checked)}
                    className="mt-0.5 size-4 accent-[var(--brand)]"
                  />
                  <span className="flex flex-col gap-0.5">
                    <span className="font-medium">{t("Publish now")}</span>
                    <span className="text-xs text-muted-foreground">
                      {t(
                        "The questions go straight into the bank as published. Leave it off to keep them as drafts.",
                      )}
                    </span>
                  </span>
                </label>
              ) : null}

              {directPaper ? (
                <div className="flex flex-col gap-3 border-t border-border/70 pt-3">
                  {directError ? (
                    <p
                      role="alert"
                      className="rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive"
                    >
                      {t.text(directError)}
                    </p>
                  ) : null}
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={directLibrary}
                      disabled={directBusy}
                      onChange={(event) => setDirectLibrary(event.target.checked)}
                      className="mt-0.5 size-4 accent-[var(--brand)]"
                    />
                    <span className="flex flex-col gap-0.5">
                      <span className="font-medium">{t("Also add to My Library")}</span>
                      <span className="text-xs text-muted-foreground">
                        {t("Only kept in this paper unless ticked.")}
                      </span>
                    </span>
                  </label>
                  <Button
                    type="button"
                    variant="brand"
                    className="w-full"
                    disabled={
                      directBusy ||
                      !classId ||
                      !classSubjectId ||
                      selected.size === 0
                    }
                    onClick={async () => {
                      setDirectError(null);
                      setDirectBusy(true);
                      try {
                        const questionIds = [...selected];
                        const placements: Record<string, Placement> = {};
                        if (perQuestionPlacement) {
                          for (const id of questionIds) {
                            if (placement[id]) placements[id] = placement[id];
                          }
                        } else if (chapterId || lessonId) {
                          for (const id of questionIds) {
                            placements[id] = { chapterId, lessonId };
                          }
                        }
                        const result = await directPaper.onAddToPaper({
                          questionIds,
                          classId,
                          classSubjectId,
                          placements:
                            Object.keys(placements).length > 0
                              ? placements
                              : undefined,
                          addToLibrary: directLibrary,
                        });
                        if (!result.ok) {
                          setDirectError(result.error);
                        }
                      } catch {
                        setDirectError(t("Could not reach the server."));
                      } finally {
                        setDirectBusy(false);
                      }
                    }}
                  >
                    {directBusy ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <FilePlus2 />
                    )}
                    {t.plural(selected.size, {
                      one: "Add {count} to this paper",
                      other: "Add {count} to this paper",
                    })}
                  </Button>
                </div>
              ) : (
                <>
                  <SubmitButton
                    count={selected.size}
                    submitTarget={submitTarget}
                    publish={publish}
                  />

                  {paperPlacement ? (
                    <div className="flex flex-col gap-2 border-t border-border/70 pt-4">
                      <p className="text-sm font-medium">
                        {t("Or send them straight to a paper")}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {t(
                          "Pick an open exam and choose one of its papers, or create a new one. You can also keep these questions out of My Library.",
                        )}
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full"
                        disabled={!classId || !classSubjectId || selected.size === 0}
                        onClick={() => setPaperOpen(true)}
                      >
                        <FilePlus2 />
                        {t.plural(selected.size, {
                          one: "Add {count} to a paper",
                          other: "Add {count} to a paper",
                        })}
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
            </CardContent>
          </Card>
        </aside>
      )}
    </form>

    {paperPlacement ? (
      <AddToPaperDialog
        open={paperOpen}
        questionIds={[...selected]}
        classId={classId || undefined}
        scan={{
          jobId,
          classId,
          classSubjectId,
          placements: perQuestionPlacement ? placement : undefined,
        }}
        onClose={() => setPaperOpen(false)}
        onDone={() => {
          setPaperOpen(false);
          router.refresh();
        }}
      />
    ) : null}
    </>
  );
}

/** The draft as the library renders it, so the review card matches the bank. */
function cqPayloadFrom(draft: QuestionDraft): CqPayload {
  return {
    stem: draft.stem,
    parts: draft.parts.map((part) => ({
      key: part.key,
      text: part.text,
      marks: part.marks,
      ...(part.kind === "mcq"
        ? { options: part.options, correctIndex: part.correctIndex }
        : { answer: part.answer }),
    })),
    ...(draft.passage !== undefined ? { passage: draft.passage } : {}),
    ...(draft.gapAnswers !== undefined ? { gapAnswers: draft.gapAnswers } : {}),
    ...(draft.tableCompletion ? { tableCompletion: draft.tableCompletion } : {}),
    ...(draft.matchingColumns ? { matchingColumns: draft.matchingColumns } : {}),
    ...(draft.sentenceOrder ? { sentenceOrder: draft.sentenceOrder } : {}),
  };
}

type EditPart = {
  id: number;
  /* What the rich-text editors start from. Feeding live state back in would
     rewrite the contenteditable on every keystroke and move the caret. */
  initialText: string;
  initialAnswer: string;
  initialOptions: string[];
  text: string;
  answer: string;
  marks: string;
  kind: "text" | "mcq";
  options: string[];
  correctIndex: number;
};

let nextPartId = 0;

function blankPart(): EditPart {
  nextPartId += 1;
  return {
    id: nextPartId,
    initialText: "",
    initialAnswer: "",
    initialOptions: ["", "", "", ""],
    text: "",
    answer: "",
    marks: "1",
    kind: "text",
    options: ["", "", "", ""],
    correctIndex: -1,
  };
}

function editPartsFrom(draft: ExtractedQuestion["draft"]): EditPart[] {
  return draft.parts.map((part) => {
    nextPartId += 1;
    return {
      id: nextPartId,
      initialText: part.text,
      initialAnswer: part.answer,
      initialOptions: [...part.options],
      text: part.text,
      answer: part.answer,
      marks: String(part.marks),
      kind: part.kind,
      options: [...part.options],
      correctIndex: part.correctIndex,
    };
  });
}

/** The structured layout fields of a CQ, so the editor edits what the type uses. */
type EditLayout = {
  passage?: string;
  gapAnswers?: string[];
  matchingColumns?: MatchingColumns;
  tableCompletion?: TableCompletion;
  sentenceOrder?: SentenceOrder;
};

function editLayoutFrom(draft: ExtractedQuestion["draft"]): EditLayout {
  const layout: EditLayout = {};
  if (draft.passage !== undefined) layout.passage = draft.passage;
  if (Array.isArray(draft.gapAnswers)) layout.gapAnswers = [...draft.gapAnswers];
  if (draft.matchingColumns) {
    layout.matchingColumns = {
      rows: draft.matchingColumns.rows.map((row) => [...row]),
    };
  }
  if (draft.tableCompletion) {
    layout.tableCompletion = {
      ...(draft.tableCompletion.caption !== undefined
        ? { caption: draft.tableCompletion.caption }
        : {}),
      columns: [...draft.tableCompletion.columns],
      ...(draft.tableCompletion.topRows
        ? {
              topRows: draft.tableCompletion.topRows.map((row) =>
                  row.map((cell) => ({ ...cell })),
              ),
          }
        : {}),
      rows: draft.tableCompletion.rows.map((row) =>
        row.map((cell) => ({ ...cell })),
      ),
    };
  }
  if (draft.sentenceOrder) {
    layout.sentenceOrder = {
      sentences: [...draft.sentenceOrder.sentences],
      positions: [...draft.sentenceOrder.positions],
    };
  }
  return layout;
}

/** The grid of a columns-matching question, one input per cell. */
function MatchingGridEditor({
  columns,
  onChange,
}: {
  columns: MatchingColumns;
  onChange: (next: MatchingColumns) => void;
}) {
  const t = useT();
  const width = columns.rows.reduce(
    (max, row) => Math.max(max, row.length),
    0,
  );

  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-medium text-foreground">
        {t("Columns and rows")}
      </span>
      {columns.rows.map((row, rowIndex) => (
        <div
          key={rowIndex}
          className="grid gap-1.5"
          style={{ gridTemplateColumns: `repeat(${width}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: width }, (_, cellIndex) => (
            <Input
              key={cellIndex}
              value={plain(row[cellIndex] ?? "")}
              aria-label={t("Row {row}, column {column}", {
                row: rowIndex + 1,
                column: cellIndex + 1,
              })}
              onChange={(event) => {
                const next = columns.rows.map((cells) => [...cells]);
                next[rowIndex][cellIndex] = event.target.value;
                onChange({ rows: next });
              }}
              className="h-9 text-xs"
            />
          ))}
        </div>
      ))}
    </div>
  );
}

type ReviewCell = { text: string; gap: boolean; colSpan: number };
type ReviewRowSection = "top" | "body";

function toReviewRow(row: TableCell[], width: number): ReviewCell[] {
  return normalizeTableRow(row, width).map((cell) => ({
    text: cell.text,
    gap: cell.gap === true,
    colSpan: cell.colSpan ?? 1,
  }));
}

function rewriteReviewRow(row: ReviewCell[], width: number): ReviewCell[] {
  return toReviewRow(
    row.map((cell) => ({
      text: cell.text,
      ...(cell.gap ? { gap: true } : {}),
      ...(cell.colSpan > 1 ? { colSpan: cell.colSpan } : {}),
    })),
    width,
  );
}

function serializeReviewRow(row: ReviewCell[]): TableCell[] {
  return row.map((cell) => ({
    text: cell.text,
    ...(cell.gap ? { gap: true } : {}),
    ...(cell.colSpan > 1 ? { colSpan: cell.colSpan } : {}),
  }));
}

/** An information-transfer table: caption, headers and cells with gap toggles. */
function TableCompletionEditor({
  table,
  onChange,
}: {
  table: TableCompletion;
  onChange: (next: TableCompletion) => void;
}) {
  const t = useT();
  const columnCount = Math.max(table.columns.length, 1);
  const topRows = (table.topRows ?? []).map((row) =>
    toReviewRow(row, columnCount),
  );
  const bodyRows = table.rows.map((row) => toReviewRow(row, columnCount));

  const gapNumbers = new Map<string, number>();
  let gapCounter = 0;
  for (const [section, list] of [
    ["top", topRows],
    ["body", bodyRows],
  ] as const) {
    list.forEach((row, rowIndex) =>
      row.forEach((cell, cellIndex) => {
        if (!cell.gap) return;
        gapNumbers.set(`${section}-${rowIndex}-${cellIndex}`, gapCounter);
        gapCounter += 1;
      }),
    );
  }
  const gapCount = gapCounter;

  function blankRow(width: number): ReviewCell[] {
    return Array.from({ length: width }, () => ({
      text: "",
      gap: false,
      colSpan: 1,
    }));
  }

  function write(
    top: ReviewCell[][],
    body: ReviewCell[][],
    columns: string[] = table.columns,
  ) {
    onChange({
      ...table,
      columns,
      topRows: top.map(serializeReviewRow),
      rows: body.map(serializeReviewRow),
    });
  }

  function patchCell(
    section: ReviewRowSection,
    rowIndex: number,
    cellIndex: number,
    patch: Partial<ReviewCell>,
  ) {
    const apply = (rows: ReviewCell[][]) =>
      rows.map((row, index) =>
        index === rowIndex
          ? row.map((cell, position) =>
                position === cellIndex ? { ...cell, ...patch } : cell,
            )
          : row,
      );
    if (section === "top") write(apply(topRows), bodyRows);
    else write(topRows, apply(bodyRows));
  }

  function changeSpan(
    section: ReviewRowSection,
    rowIndex: number,
    cellIndex: number,
    colSpan: number,
  ) {
    const apply = (rows: ReviewCell[][]) =>
      rows.map((row, index) =>
        index === rowIndex
          ? rewriteReviewRow(
                row.map((cell, position) =>
                    position === cellIndex ? { ...cell, colSpan } : cell,
                ),
                columnCount,
            )
          : row,
      );
    if (section === "top") write(apply(topRows), bodyRows);
    else write(topRows, apply(bodyRows));
  }

  function changeColumn(index: number, value: string) {
    const columns = [...table.columns];
    columns[index] = value;
    onChange({ ...table, columns });
  }

  function addColumn() {
    if (table.columns.length >= TABLE_COMPLETION_MAX_COLUMNS) return;
    const nextWidth = columnCount + 1;
    const blank: ReviewCell = { text: "", gap: false, colSpan: 1 };
    write(
      topRows.map((row) => rewriteReviewRow([...row, blank], nextWidth)),
      bodyRows.map((row) => rewriteReviewRow([...row, blank], nextWidth)),
      [...table.columns, ""],
    );
  }

  function removeColumn(index: number) {
    if (table.columns.length <= 2) return;
    const shrink = (row: ReviewCell[]) => {
      let used = 0;
      const kept: ReviewCell[] = [];
      for (const cell of row) {
        const span = Math.max(cell.colSpan, 1);
        const start = used;
        const end = used + span;
        used = end;
        if (index < start || index >= end) {
          kept.push(cell);
        } else if (span > 1) {
          kept.push({ ...cell, colSpan: span - 1 });
        }
      }
      return rewriteReviewRow(kept, columnCount - 1);
    };
    write(
      topRows.map(shrink),
      bodyRows.map(shrink),
      table.columns.filter((_, columnIndex) => columnIndex !== index),
    );
  }

  function addRow(section: ReviewRowSection) {
    if (section === "top") {
      if (topRows.length >= TABLE_COMPLETION_MAX_ROWS) return;
      write([...topRows, blankRow(columnCount)], bodyRows);
      return;
    }
    if (bodyRows.length >= TABLE_COMPLETION_MAX_ROWS) return;
    write(topRows, [...bodyRows, blankRow(columnCount)]);
  }

  function removeRow(section: ReviewRowSection, index: number) {
    if (section === "top") {
      write(
        topRows.filter((_, rowIndex) => rowIndex !== index),
        bodyRows,
      );
      return;
    }
    if (bodyRows.length <= 1) return;
    write(
      topRows,
      bodyRows.filter((_, rowIndex) => rowIndex !== index),
    );
  }

  function renderRow(
    section: ReviewRowSection,
    row: ReviewCell[],
    rowIndex: number,
  ) {
    let columnStart = 1;
    return (
      <div
        key={`${section}-${rowIndex}`}
        className="min-w-0 space-y-3 rounded-2xl border border-border bg-white p-3"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-muted-foreground">
            {t("Row {number}", { number: rowIndex + 1 })}
          </span>
          <button
            type="button"
            onClick={() => removeRow(section, rowIndex)}
            disabled={section === "body" && bodyRows.length <= 1}
            aria-label={t("Remove row {number}", {
              number: rowIndex + 1,
            })}
            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground transition hover:text-destructive disabled:opacity-40"
          >
            <Trash2 className="size-3.5" />
            {t("Remove row {number}", { number: rowIndex + 1 })}
          </button>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
          {row.map((cell, cellIndex) => {
            const span = Math.min(
              Math.max(cell.colSpan, 1),
              columnCount - (columnStart - 1),
            );
            const from = columnStart;
            const to = columnStart + span - 1;
            columnStart = to + 1;
            const remaining = columnCount - (from - 1);
            const gapNumber = gapNumbers.get(
              `${section}-${rowIndex}-${cellIndex}`,
            );
            const label =
              span > 1
                ? t("Cols {from}–{to}", { from, to })
                : plain(table.columns[from - 1] ?? "") ||
                  t("Column {number}", { number: from });
            return (
              <div
                key={cellIndex}
                className={
                  cell.gap
                    ? "min-w-0 rounded-xl border border-brand/40 bg-brand/5 p-2.5"
                    : "min-w-0 rounded-xl border border-border/70 bg-surface/40 p-2.5"
                }
              >
                <div className="mb-1.5 flex items-center justify-between gap-1">
                  <span className="truncate text-[11px] font-semibold text-muted-foreground">
                    {label}
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-foreground">
                      {t("Span")}
                      <select
                        value={span}
                        aria-label={t("Span")}
                        onChange={(event) =>
                          changeSpan(
                            section,
                            rowIndex,
                            cellIndex,
                            Number(event.target.value),
                          )
                        }
                        className="h-6 rounded-md border border-border bg-white px-1 text-[11px] text-foreground"
                      >
                        {Array.from({ length: remaining }, (_, i) => i + 1).map(
                          (value) => (
                            <option key={value} value={value}>
                              {value}
                            </option>
                          ),
                        )}
                      </select>
                    </label>
                    <label className="inline-flex shrink-0 cursor-pointer select-none items-center gap-1 text-[11px] font-semibold text-foreground">
                      <input
                        type="checkbox"
                        checked={cell.gap}
                        aria-label={t("Gap in row {row}, column {column}", {
                          row: rowIndex + 1,
                          column: from,
                        })}
                        onChange={(event) =>
                          patchCell(section, rowIndex, cellIndex, {
                            gap: event.target.checked,
                          })
                        }
                        className="size-3.5 rounded accent-[var(--brand)]"
                      />
                      {t("Gap")}
                    </label>
                  </div>
                </div>
                <Input
                  value={plain(cell.text)}
                  aria-label={t("Row {row}, column {column}", {
                    row: rowIndex + 1,
                    column: from,
                  })}
                  placeholder={cell.gap ? `(${romanOptionKey(gapNumber ?? 0)})` : undefined}
                  onChange={(event) =>
                    patchCell(section, rowIndex, cellIndex, {
                      text: event.target.value,
                    })
                  }
                  className="h-8 rounded-lg bg-white px-2.5 text-xs"
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <label className="flex flex-col gap-1.5 text-xs text-muted-foreground">
        {t("Table caption")}
        <Input
          value={table.caption ?? ""}
          onChange={(event) =>
            onChange({ ...table, caption: event.target.value })
          }
          className="h-9 w-full text-xs"
        />
      </label>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-full border border-brand/20 bg-brand/5 px-3 py-1 text-xs font-semibold text-brand">
          {gapCount === 0
            ? t("Mark at least one table cell as a gap.")
            : t("{count} gaps in this table.", { count: gapCount })}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addColumn}
            disabled={table.columns.length >= TABLE_COMPLETION_MAX_COLUMNS}
          >
            <Plus />
            {t("Add column")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => addRow("body")}
            disabled={bodyRows.length >= TABLE_COMPLETION_MAX_ROWS}
          >
            <Plus />
            {t("Add row")}
          </Button>
        </div>
      </div>

      <div className="min-w-0 space-y-2 rounded-2xl border border-border bg-surface/60 p-3">
        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
          {t("Columns and rows")}
        </p>
        <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
          {table.columns.map((column, index) => (
            <div
              key={index}
              className="flex min-w-0 items-center gap-1 rounded-xl border border-border bg-white px-2 py-1.5"
            >
              <Input
                value={plain(column)}
                aria-label={t("Column {number}", { number: index + 1 })}
                onChange={(event) => changeColumn(index, event.target.value)}
                className="h-7 min-w-0 flex-1 rounded-none border-0 bg-transparent px-0 text-xs font-semibold shadow-none focus-visible:bg-transparent focus-visible:ring-0"
              />
              <button
                type="button"
                onClick={() => removeColumn(index)}
                disabled={table.columns.length <= 2}
                aria-label={t("Remove column {number}", { number: index + 1 })}
                className="shrink-0 rounded-full p-1 text-muted-foreground transition hover:bg-surface hover:text-destructive disabled:opacity-40"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="min-w-0 space-y-2 rounded-2xl border border-dashed border-border bg-surface/40 p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-foreground">
              {t("Rows above the header")}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {t(
                "Rows printed above the column headers, like a band across the table.",
              )}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => addRow("top")}
            disabled={topRows.length >= TABLE_COMPLETION_MAX_ROWS}
          >
            <Plus />
            {t("Add band row")}
          </Button>
        </div>
        {topRows.length > 0
          ? topRows.map((row, rowIndex) => renderRow("top", row, rowIndex))
          : null}
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        {bodyRows.map((row, rowIndex) => renderRow("body", row, rowIndex))}
      </div>
    </div>
  );
}

/** Story sentences, printed order one per line; the answer order is kept. */
function SentenceOrderEditor({
  order,
  onChange,
}: {
  order: SentenceOrder;
  onChange: (next: SentenceOrder) => void;
}) {
  const t = useT();

  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-medium text-foreground">
        {t("Sentences, one per line")}
      </span>
      <textarea
        defaultValue={order.sentences.map((sentence) => plain(sentence)).join("\n")}
        aria-label={t("Sentences, one per line")}
        onChange={(event) => {
          const sentences = event.target.value
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean);
          onChange({
            sentences,
            positions:
              order.positions.length === sentences.length
                ? [...order.positions]
                : sentences.map((_, index) => index + 1),
          });
        }}
        rows={Math.max(order.sentences.length, 3)}
        className="w-full rounded-xl border border-border bg-white px-3 py-2 text-sm outline-none focus-visible:border-border focus-visible:ring-2 focus-visible:ring-ring/25"
      />
    </div>
  );
}

function QuestionCard({
  question,
  checked,
  onToggle,
  locked,
  questionLinkBase,
  editable,
  ready,
  answerIndex,
  fixable,
  markedByReviewer,
  saving,
  placement,
  chapterOptions,
  onPlacementChange,
  onChoose,
  onSaveEdit,
  onSaved,
  imageUpload,
  typeLabels,
  types = [],
}: {
  question: ExtractedQuestion;
  checked: boolean;
  onToggle: () => void;
  locked: boolean;
  questionLinkBase?: string;
  editable: boolean;
  ready: boolean;
  answerIndex: number;
  fixable: boolean;
  markedByReviewer: boolean;
  saving: boolean;
  /** Present only when the review page places each question separately. */
  placement?: Placement;
  chapterOptions?: ChapterOption[];
  onPlacementChange?: (patch: Partial<Placement>) => void;
  onChoose: (index: number) => void;
  onSaveEdit: (edit: ExtractionQuestionEdit) => Promise<ActionState>;
  onSaved: () => void;
  imageUpload?: (file: File) => Promise<string>;
  typeLabels?: Record<string, string>;
  types?: ExtractionTypeHint[];
}) {
  const t = useT();
  const partsMarks = question.draft.parts.reduce((sum, part) => sum + part.marks, 0);
  const marks = question.draft.marks ?? (partsMarks > 0 ? partsMarks : null);
  const pictures = stemPictures(question.draft.stem);
  const chooses = fixable && !locked;
  const stemText = plain(question.draft.stem);

  const router = useRouter();
  const [editing, setEditing] = React.useState(false);
  const [stem, setStem] = React.useState("");
  const [stemInitial, setStemInitial] = React.useState("");
  const [parts, setParts] = React.useState<EditPart[]>([]);
  const [layout, setLayout] = React.useState<EditLayout>({});
  const [options, setOptions] = React.useState<string[]>([]);
  const [optionsInitial, setOptionsInitial] = React.useState<string[]>([]);
  const [correctIndex, setCorrectIndex] = React.useState(-1);
  const [statements, setStatements] = React.useState<string[]>([]);
  const [statementPrompt, setStatementPrompt] = React.useState("");
  const [stimulusMcqs, setStimulusMcqs] = React.useState<StimulusMcqRow[]>(() =>
    toStimulusMcqRows(),
  );
  const [wholeMarks, setWholeMarks] = React.useState("1");
  const [questionTypeKey, setQuestionTypeKey] = React.useState(
    question.draft.questionTypeKey ?? "",
  );
  const [savingEdit, setSavingEdit] = React.useState(false);
  const [editError, setEditError] = React.useState<string | null>(null);

  const canEdit = editable && !locked && !question.questionId;
  const layoutGapAnswers = layout.gapAnswers ?? [];

  function startEdit() {
    setStemInitial(question.draft.stem);
    setStem(question.draft.stem);
    setParts(editPartsFrom(question.draft));
    setLayout(editLayoutFrom(question.draft));
    setOptionsInitial([...question.draft.options]);
    setOptions([...question.draft.options]);
    setCorrectIndex(question.draft.correctIndex);
    setStatements([...(question.draft.statements ?? [])]);
    setStatementPrompt(question.draft.statementPrompt ?? "");
    setStimulusMcqs(toStimulusMcqRows(question.draft.stimulusMcqs));
    setWholeMarks(String(question.draft.marks ?? 1));
    setQuestionTypeKey(question.draft.questionTypeKey ?? "");
    setEditError(null);
    setEditing(true);
  }

  function patchPart(id: number, patch: Partial<EditPart>) {
    setParts((current) =>
      current.map((part) => (part.id === id ? { ...part, ...patch } : part)),
    );
  }

  function patchLayout(patch: Partial<EditLayout>) {
    setLayout((current) => ({ ...current, ...patch }));
  }

  const typeOptions = React.useMemo(() => {
    if (types.length > 0) {
      return types
        .filter((entry) => {
          const shape = entry.shape.toLowerCase() as SectionShape;
          const storage = SHAPE_STORAGE_TYPE[shape];
          return !storage || storage === question.draft.type;
        })
        .map((entry) => ({
          key: entry.key,
          label: typeLabels?.[entry.key] ?? entry.labelBn ?? entry.label,
          shape: entry.shape.toLowerCase() as SectionShape,
        }));
    }
    return Object.entries(typeLabels ?? {}).map(([key, label]) => ({
      key,
      label,
      shape: (question.draft.type === "MCQ" ? "mcq" : "parts") as SectionShape,
    }));
  }, [types, typeLabels, question.draft.type]);

  function changeQuestionType(nextKey: string) {
    setQuestionTypeKey(nextKey);
    const chosen = typeOptions.find((entry) => entry.key === nextKey);
    if (!chosen || question.draft.type === "MCQ") return;

    const hint = { key: chosen.key, shape: chosen.shape };
    if (isMatchingColumnsType(hint)) {
      const colCount =
        chosen.key.trim().toLowerCase() === PARTS_OF_SENTENCES_KEY ? 3 : 2;
      setLayout((current) => ({
        matchingColumns: current.matchingColumns ?? {
          rows: [
            Array.from({ length: colCount }, () => ""),
            Array.from({ length: colCount }, () => ""),
          ],
        },
      }));
      setParts([]);
      return;
    }

    if (isTableCompletionType(hint)) {
      setLayout((current) => ({
        passage: current.passage ?? "",
        gapAnswers: current.gapAnswers?.length ? current.gapAnswers : [""],
        tableCompletion: current.tableCompletion ?? {
          caption: "",
          columns: ["", ""],
          rows: [
            [
              { text: "", gap: false, colSpan: 1 },
              { text: "", gap: true, colSpan: 1 },
            ],
          ],
        },
      }));
      setParts([]);
      return;
    }

    if (isSentenceOrderType(hint)) {
      setLayout((current) => ({
        sentenceOrder: current.sentenceOrder ?? {
          sentences: ["", ""],
          positions: [1, 2],
        },
      }));
      setParts([]);
      return;
    }

    if (chosen.shape === "gap_fill") {
      const count = isGapFillWordsType(hint)
        ? GAP_FILL_WORDS_COUNT
        : GAP_FILL_COUNT;
      setLayout((current) => ({
        passage: current.passage ?? "",
        gapAnswers: current.gapAnswers?.length
          ? current.gapAnswers
          : Array.from({ length: count }, () => ""),
      }));
      setParts([]);
      return;
    }

    // Standard parts / pair / topic CQ: clear grid/gap layouts.
    setLayout({});
    if (chosen.shape === "parts" && parts.length === 0) {
      setParts([blankPart()]);
    }
  }

  function saveEdit() {
    setEditError(null);
    setSavingEdit(true);

    const typePatch =
      typeOptions.length > 0
        ? { questionTypeKey: questionTypeKey || null }
        : {};
    const isStimulusMcqEdit =
      questionTypeKey === "mcq_stimulus" ||
      (question.draft.stimulusMcqs?.length ?? 0) > 0;
    const edit: ExtractionQuestionEdit =
      question.draft.type === "MCQ"
        ? isStimulusMcqEdit
          ? {
              stem,
              marks: Math.max(1, stimulusMcqs.length),
              parts: [],
              options: [],
              correctIndex: -1,
              stimulusMcqs: fromStimulusMcqRows(stimulusMcqs),
              ...typePatch,
            }
          : {
              stem,
              marks: question.draft.marks,
              parts: [],
              options,
              correctIndex,
              statements,
              statementPrompt,
              ...typePatch,
            }
        : {
            stem,
            marks: parts.length === 0 ? Number(wholeMarks) || 1 : null,
            ...typePatch,
            parts: parts.map((part, index) => ({
              key: cqPartKey(index),
              text: part.text,
              marks: Number(part.marks) || 1,
              answer: part.kind === "mcq" ? "" : part.answer,
              kind: part.kind,
              options: part.kind === "mcq" ? part.options : [],
              correctIndex: part.kind === "mcq" ? part.correctIndex : -1,
            })),
            ...(layout.passage !== undefined
              ? { passage: layout.passage }
              : {}),
            ...(layout.gapAnswers !== undefined
              ? { gapAnswers: layout.gapAnswers }
              : {}),
            ...(layout.matchingColumns !== undefined
              ? { matchingColumns: layout.matchingColumns }
              : {}),
            ...(layout.tableCompletion !== undefined
              ? { tableCompletion: layout.tableCompletion }
              : {}),
            ...(layout.sentenceOrder !== undefined
              ? { sentenceOrder: layout.sentenceOrder }
              : {}),
          };

    React.startTransition(async () => {
      const result = await onSaveEdit(edit);
      setSavingEdit(false);

      if (result.error) {
        setEditError(t.text(result.error));
        return;
      }

      setEditing(false);
      onSaved();
      router.refresh();
    });
  }

  return (
    <div
      className={cn(
        "flex gap-3 rounded-2xl border p-4 transition",
        checked && ready ? "border-brand bg-brand-50/40" : "border-border",
        !ready && "bg-surface/60",
      )}
    >
      <input
        type="checkbox"
        name="selected"
        value={question.id}
        checked={checked}
        disabled={!ready || locked}
        onChange={onToggle}
        aria-label={t("Add this question")}
        className={cn(
          "mt-1 size-4 shrink-0 accent-[var(--brand)]",
          locked && "invisible",
        )}
      />

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant={question.draft.type === "MCQ" ? "brand" : "outline"}>
            {typeLabels?.[question.draft.questionTypeKey ?? ""] ??
              t(question.draft.type)}
          </Badge>
          <span>{t.text(LANGUAGE_LABEL[question.draft.language])}</span>
          {questionDifficultyLabel(question.draft.difficulty) ? (
            <span>{t.text(questionDifficultyLabel(question.draft.difficulty))}</span>
          ) : null}
          {marks !== null ? (
            <span>{t.plural(marks, { one: "{count} mark", other: "{count} marks" })}</span>
          ) : null}
          {question.questionId ? (
            <Badge variant="success">{t("Added")}</Badge>
          ) : !ready ? (
            <Badge variant="danger">{t("Needs fixing")}</Badge>
          ) : locked ? (
            <Badge variant="muted">{t("Not added")}</Badge>
          ) : markedByReviewer ||
            question.draft.correctIndex >= 0 ||
            (question.draft.stimulusMcqs ?? []).some((m) => m.correctIndex >= 0) ? (
            <Badge variant="success">{t("Answer set")}</Badge>
          ) : null}
        </div>

        {question.draft.type === "MCQ" ? (
          <>
            {plain(question.draft.passage ?? "") ? (
              <p className="rounded-lg border border-border/70 bg-surface/50 px-2.5 py-1.5 text-xs text-muted-foreground">
                {plain(question.draft.passage ?? "")}
              </p>
            ) : null}

            <p className="text-sm font-medium">
              <MathText text={stemText || question.preview} />
            </p>

            {pictures.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {pictures.map((src) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={src}
                    src={src}
                    alt={t("Picture in this question")}
                    className="h-16 w-auto max-w-40 rounded-lg border border-border/70 bg-white object-contain"
                  />
                ))}
              </div>
            ) : null}
          </>
        ) : null}

        {placement && onPlacementChange ? (
          <div className="flex flex-wrap items-center gap-2">
            <select
              name={`placement.${question.id}.chapterId`}
              aria-label={t("Chapter for this question")}
              value={placement.chapterId}
              onChange={(event) =>
                onPlacementChange({
                  chapterId: event.target.value,
                  lessonId: "",
                })
              }
              className={cn(SELECT_CLASS, "h-9 w-auto min-w-40 flex-1 text-xs")}
            >
              <option value="">{t("No chapter")}</option>
              {(chapterOptions ?? []).map((chapter) => (
                <option key={chapter.id} value={chapter.id}>
                  {labelFor(chapter.title, chapter.titleBn)}
                </option>
              ))}
            </select>
            <select
              name={`placement.${question.id}.lessonId`}
              aria-label={t("Lesson for this question")}
              value={placement.lessonId}
              disabled={
                !(chapterOptions ?? []).some(
                  (chapter) => chapter.id === placement.chapterId,
                )
              }
              onChange={(event) =>
                onPlacementChange({ lessonId: event.target.value })
              }
              className={cn(SELECT_CLASS, "h-9 w-auto min-w-36 flex-1 text-xs")}
            >
              <option value="">{t("No lesson")}</option>
              {(
                (chapterOptions ?? []).find(
                  (chapter) => chapter.id === placement.chapterId,
                )?.lessons ?? []
              ).map((lesson) => (
                <option key={lesson.id} value={lesson.id}>
                  {labelFor(lesson.title, lesson.titleBn)}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {question.draft.type === "MCQ" ? (
          editing ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-brand/40 bg-brand-50/30 p-3">
              {typeOptions.length > 0 ? (
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-foreground">
                    {t("Question type")}
                  </span>
                  <select
                    name={`edit_${question.id}_type`}
                    value={questionTypeKey}
                    onChange={(event) => changeQuestionType(event.target.value)}
                    className={cn(SELECT_CLASS, "h-9 text-xs")}
                  >
                    <option value="">{t(question.draft.type)}</option>
                    {typeOptions.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">
                  {questionTypeKey === "mcq_stimulus" ||
                  (question.draft.stimulusMcqs?.length ?? 0) > 0
                    ? t("Stimulus")
                    : t("Question text")}
                </span>
                <RichTextEditor
                  name={`edit_${question.id}_stem`}
                  defaultValue={stemInitial}
                  placeholder={t("Type the question…")}
                  minHeight={80}
                  ariaLabel={t("Question text")}
                  voiceLanguage={question.draft.language}
                  onChange={setStem}
                  imageUpload={imageUpload}
                />
              </div>

              {questionTypeKey === "mcq_stimulus" ||
              (question.draft.stimulusMcqs?.length ?? 0) > 0 ? (
                <StimulusMcqEditor
                  rows={stimulusMcqs}
                  onChange={setStimulusMcqs}
                  language={question.draft.language}
                  imageUpload={imageUpload}
                  emitHiddenInput={false}
                />
              ) : (
                <div className="flex flex-col gap-2">
                  <McqStatementsEditor
                    value={statements}
                    promptValue={statementPrompt}
                    onChange={(nextStatements, nextPrompt) => {
                      setStatements(nextStatements);
                      setStatementPrompt(nextPrompt);
                    }}
                    language={question.draft.language}
                    emitHiddenInput={false}
                  />
                  <div className="flex flex-col gap-1.5">
                    {options.map((option, index) => (
                    <div key={index} className="flex items-start gap-2">
                      <input
                        type="radio"
                        name={`edit_${question.id}_correct`}
                        checked={correctIndex === index}
                        onChange={() => setCorrectIndex(index)}
                        aria-label={t("Mark option {letter} as the answer", {
                          letter: "ABCD"[index],
                        })}
                        className="mt-2.5 size-4 shrink-0 accent-[var(--brand)]"
                      />
                      <span className="mt-2 w-5 shrink-0 text-xs text-muted-foreground">
                        {"ABCD"[index]}.
                      </span>
                      <div className="min-w-0 flex-1">
                        <RichTextEditor
                          name={`edit_${question.id}_option_${index}`}
                          defaultValue={optionsInitial[index] ?? ""}
                          placeholder={t("Option {letter}", {
                            letter: "ABCD"[index],
                          })}
                          minHeight={40}
                          ariaLabel={t("Option {letter}", {
                            letter: "ABCD"[index],
                          })}
                          voiceLanguage={question.draft.language}
                          imageUpload={imageUpload}
                          onChange={(html) =>
                            setOptions((current) =>
                              current.map((item, at) =>
                                at === index ? html : item,
                              ),
                            )
                          }
                        />
                      </div>
                    </div>
                  ))}
                  </div>
                </div>
              )}

              {editError ? (
                <p role="alert" className="text-xs text-destructive">
                  {t.text(editError)}
                </p>
              ) : null}

              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setEditing(false)}
                  disabled={savingEdit}
                >
                  {t("Cancel")}
                </Button>
                <Button
                  type="button"
                  variant="brand"
                  size="sm"
                  onClick={saveEdit}
                  disabled={savingEdit}
                >
                  {savingEdit ? <Loader2 className="animate-spin" /> : <Save />}
                  {savingEdit ? t("Saving…") : t("Save changes")}
                </Button>
              </div>
            </div>
          ) : (question.draft.stimulusMcqs?.length ?? 0) > 0 ? (
            <div className="flex flex-col gap-2">
              {(question.draft.stimulusMcqs ?? []).map((mcq, sIdx) => (
                <div
                  key={mcq.id || sIdx}
                  className="rounded-xl border border-border/60 bg-surface/40 p-2.5 text-sm"
                >
                  <p className="font-medium">
                    {sIdx + 1}. <MathText text={plain(mcq.stem)} />
                  </p>
                  {(mcq.statements ?? []).length > 0 ? (
                    <ul className="mt-1 space-y-0.5 pl-4 text-xs text-muted-foreground">
                      {(mcq.statements ?? []).map((st, idx) => (
                        <li key={idx}>
                          {romanOptionKey(idx)}. <MathText text={plain(st)} />
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <ol className="mt-1 grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                    {mcq.options.map((opt, oIdx) =>
                      plain(opt) ? (
                        <li
                          key={oIdx}
                          className={
                            oIdx === mcq.correctIndex
                              ? "font-medium text-brand-700"
                              : undefined
                          }
                        >
                          {"ABCD"[oIdx]}. <MathText text={plain(opt)} />
                        </li>
                      ) : null,
                    )}
                  </ol>
                </div>
              ))}
              {canEdit ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-fit"
                  onClick={startEdit}
                >
                  <Pencil /> {t("Edit question")}
                </Button>
              ) : null}
            </div>
          ) : (
            <>
              {(question.draft.statements?.length ?? 0) > 0 ? (
                <div className="flex flex-col gap-0.5 pl-4 text-xs text-muted-foreground">
                  <ol className="space-y-0.5">
                    {(question.draft.statements ?? []).map((st, idx) => (
                      <li key={idx}>
                        {romanOptionKey(idx)}. <MathText text={plain(st)} />
                      </li>
                    ))}
                  </ol>
                  <p className="font-medium text-foreground">
                    {question.draft.statementPrompt?.trim() ||
                      (question.draft.language !== "EN"
                        ? "নিচের কোনটি সঠিক?"
                        : "Which of the following is correct?")}
                  </p>
                </div>
              ) : null}
              <ol className="grid gap-1 text-sm text-muted-foreground sm:grid-cols-2">
                {question.draft.options.map((option, index) =>
                  plain(option) ? (
                    <li key={index}>
                      {chooses ? (
                        <button
                          type="button"
                          onClick={() => onChoose(index)}
                          disabled={saving}
                          aria-pressed={index === answerIndex}
                          className={cn(
                            "flex w-full items-start gap-1.5 rounded-xl px-2 py-1 text-left transition",
                            index === answerIndex
                              ? "bg-brand-50 font-medium text-foreground ring-1 ring-brand/40"
                              : "hover:bg-surface",
                            saving && index !== answerIndex && "opacity-60",
                          )}
                        >
                          <span>{"ABCD"[index]}.</span>
                          <MathText text={plain(option)} />
                        </button>
                      ) : (
                        <div
                          className={cn(
                            "flex gap-1.5 px-2 py-1",
                            index === answerIndex && "font-medium text-foreground",
                          )}
                        >
                          <span>{"ABCD"[index]}.</span>
                          <MathText text={plain(option)} />
                        </div>
                      )}
                    </li>
                  ) : null,
                )}
              </ol>
              {canEdit ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-fit"
                  onClick={startEdit}
                >
                  <Pencil /> {t("Edit question")}
                </Button>
              ) : null}
            </>
          )
        ) : editing ? (
          <div className="flex flex-col gap-3 rounded-2xl border border-brand/40 bg-brand-50/30 p-3">
            {typeOptions.length > 0 ? (
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">
                  {t("Question type")}
                </span>
                <select
                  name={`edit_${question.id}_type`}
                  value={questionTypeKey}
                  onChange={(event) => changeQuestionType(event.target.value)}
                  className={cn(SELECT_CLASS, "h-9 text-xs")}
                >
                  <option value="">{t(question.draft.type)}</option>
                  {typeOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">
                {t("Question text")}
              </span>
              <RichTextEditor
                name={`edit_${question.id}_stem`}
                defaultValue={stemInitial}
                placeholder={t("Type the question…")}
                minHeight={80}
                ariaLabel={t("Question text")}
                voiceLanguage={question.draft.language}
                onChange={setStem}
                imageUpload={imageUpload}
              />
            </div>

            <div className="flex flex-col gap-2">
              {parts.map((part, index) => (
                <PartEditorRow
                  key={part.id}
                  part={part}
                  index={index}
                  language={question.draft.language}
                  imageUpload={imageUpload}
                  onChange={(patch) => patchPart(part.id, patch)}
                  onRemove={() =>
                    setParts((current) =>
                      current.filter((item) => item.id !== part.id),
                    )
                  }
                />
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setParts((current) => [...current, blankPart()])}
                disabled={savingEdit}
              >
                <Plus /> {t("Add part")}
              </Button>
              {parts.length === 0 ? (
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  {t("Marks")}
                  <Input
                    type="number"
                    min={0.5}
                    max={100}
                    step={0.5}
                    value={wholeMarks}
                    onChange={(event) => setWholeMarks(event.target.value)}
                    className="h-8 w-16"
                    aria-label={t("Question marks")}
                  />
                </label>
              ) : (
                <span className="text-xs text-muted-foreground">
                  {t("{count} marks in total", {
                    count: parts.reduce(
                      (sum, part) => sum + (Number(part.marks) || 0),
                      0,
                    ),
                  })}
                </span>
              )}
            </div>

            {layout.passage !== undefined ||
            layout.gapAnswers !== undefined ||
            layout.matchingColumns !== undefined ||
            layout.tableCompletion !== undefined ||
            layout.sentenceOrder !== undefined ? (
              <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-white p-3">
                <span className="text-xs font-medium text-foreground">
                  {t("Question layout")}
                </span>
                {layout.passage !== undefined ? (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs text-muted-foreground">
                      {t("Passage")}
                    </span>
                    <RichTextEditor
                      name={`edit_${question.id}_passage`}
                      defaultValue={layout.passage}
                      placeholder={t("Type the passage…")}
                      minHeight={80}
                      ariaLabel={t("Passage")}
                      voiceLanguage={question.draft.language}
                      onChange={(html) => patchLayout({ passage: html })}
                      imageUpload={imageUpload}
                    />
                  </div>
                ) : null}
                {layout.gapAnswers !== undefined ? (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs text-muted-foreground">
                      {t("Answers")}
                    </span>
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      {layoutGapAnswers.map((answer, index) => (
                        <label
                          key={index}
                          className="flex items-center gap-1.5 text-xs text-muted-foreground"
                        >
                          <span className="shrink-0">
                            ({cqPartKey(index)})
                          </span>
                          <Input
                            value={plain(answer)}
                            aria-label={t("Answer for gap {number}", {
                              number: index + 1,
                            })}
                            onChange={(event) => {
                              const gapAnswers = [...layoutGapAnswers];
                              gapAnswers[index] = event.target.value;
                              patchLayout({ gapAnswers });
                            }}
                            className="h-9 flex-1 text-xs"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                ) : null}
                {layout.matchingColumns ? (
                  <MatchingGridEditor
                    columns={layout.matchingColumns}
                    onChange={(matchingColumns) =>
                      patchLayout({ matchingColumns })
                    }
                  />
                ) : null}
                {layout.tableCompletion ? (
                  <TableCompletionEditor
                    table={layout.tableCompletion}
                    onChange={(tableCompletion) =>
                      patchLayout({ tableCompletion })
                    }
                  />
                ) : null}
                {layout.sentenceOrder ? (
                  <SentenceOrderEditor
                    order={layout.sentenceOrder}
                    onChange={(sentenceOrder) =>
                      patchLayout({ sentenceOrder })
                    }
                  />
                ) : null}
              </div>
            ) : null}

            {editError ? (
              <p role="alert" className="text-xs text-destructive">
                {t.text(editError)}
              </p>
            ) : null}

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditing(false)}
                disabled={savingEdit}
              >
                {t("Cancel")}
              </Button>
              <Button
                type="button"
                variant="brand"
                size="sm"
                onClick={saveEdit}
                disabled={savingEdit}
              >
                {savingEdit ? <Loader2 className="animate-spin" /> : <Save />}
                {savingEdit ? t("Saving…") : t("Save changes")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <QuestionBody
              payload={cqPayloadFrom(question.draft)}
              language={question.draft.language}
              marks={marks ?? undefined}
              questionTypeKey={question.draft.questionTypeKey}
              showAnswers
              className="rounded-xl border border-border/60 bg-white/60 p-3"
            />
            {question.draft.parts.length === 0 &&
            !plain(question.draft.stem) &&
            !/<img\b/i.test(question.draft.stem) ? (
              <p className="text-xs italic text-muted-foreground">
                {t("No parts — the whole question carries {count} marks.", {
                  count: marks ?? 1,
                })}
              </p>
            ) : null}
            {canEdit ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-fit"
                onClick={startEdit}
              >
                <Pencil /> {t("Edit question")}
              </Button>
            ) : null}
          </div>
        )}

        {fixable &&
        !locked &&
        !(question.draft.stimulusMcqs?.length) ? (
          <p className="text-xs text-muted-foreground">
            {answerIndex >= 0
              ? t("Answer set to option {letter}.", {
                  letter: "ABCD"[answerIndex],
                })
              : saving
                ? t("Saving the answer…")
                : t(
                    "The paper did not mark the correct answer. You can mark one above, or leave it unmarked.",
                  )}
          </p>
        ) : question.error ? (
          <p className="text-xs text-destructive">{t.text(question.error)}</p>
        ) : null}

        {question.questionId && questionLinkBase ? (
          <Link
            href={`${questionLinkBase}/${question.questionId}`}
            className="text-sm underline-offset-4 hover:underline"
          >
            {t("Open question")}
          </Link>
        ) : null}
      </div>
    </div>
  );
}

function PartEditorRow({
  part,
  index,
  language,
  onChange,
  onRemove,
  imageUpload,
}: {
  part: EditPart;
  index: number;
  language: "BN" | "EN" | "MIXED";
  onChange: (patch: Partial<EditPart>) => void;
  onRemove: () => void;
  imageUpload?: (file: File) => Promise<string>;
}) {
  const t = useT();
  const key = cqPartKey(index);
  const isMcq = part.kind === "mcq";

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-border/70 bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium">({key})</span>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {t("Marks")}
          <Input
            type="number"
            min={0.5}
            max={100}
            step={0.5}
            value={part.marks}
            onChange={(event) => onChange({ marks: event.target.value })}
            className="h-8 w-16"
            aria-label={t("Marks for part ({part})", { part: key })}
          />
        </label>
        <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={isMcq}
            onChange={(event) =>
              onChange({ kind: event.target.checked ? "mcq" : "text" })
            }
            className="size-4 accent-[var(--brand)]"
          />
          {t("Multiple choice")}
        </label>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onRemove}
          aria-label={t("Remove part ({part})", { part: key })}
        >
          <Trash2 />
        </Button>
      </div>

      <RichTextEditor
        name={`edit_${part.id}_text`}
        defaultValue={part.initialText}
        placeholder={isMcq ? t("The sub-question…") : t("Type the part…")}
        minHeight={64}
        ariaLabel={t("Part ({part}) text", { part: key })}
        voiceLanguage={language}
        onChange={(html) => onChange({ text: html })}
        imageUpload={imageUpload}
      />

      {isMcq ? (
        <div className="flex flex-col gap-1.5">
          {part.options.map((option, position) => (
            <div key={position} className="flex items-start gap-2">
              <input
                type="radio"
                name={`edit_${part.id}_correct`}
                checked={part.correctIndex === position}
                onChange={() => onChange({ correctIndex: position })}
                aria-label={t("Mark option {letter} as the answer for part ({part})", {
                  letter: romanOptionKey(position),
                  part: key,
                })}
                className="mt-2.5 size-4 shrink-0 accent-[var(--brand)]"
              />
              <span className="mt-2 w-8 shrink-0 text-xs text-muted-foreground">
                ({romanOptionKey(position)})
              </span>
              <div className="min-w-0 flex-1">
                <RichTextEditor
                  name={`edit_${part.id}_option_${position}`}
                  defaultValue={part.initialOptions[position]}
                  placeholder={t("Option {letter}", {
                    letter: romanOptionKey(position),
                  })}
                  minHeight={40}
                  ariaLabel={t("Part ({part}) option {letter}", {
                    part: key,
                    letter: romanOptionKey(position),
                  })}
                  voiceLanguage={language}
                  onChange={(html) => {
                    const next = [...part.options];
                    next[position] = html;
                    onChange({ options: next });
                  }}
                  imageUpload={imageUpload}
                />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <RichTextEditor
          name={`edit_${part.id}_answer`}
          defaultValue={part.initialAnswer}
          placeholder={t("Answer (optional)")}
          minHeight={48}
          ariaLabel={t("Part ({part}) answer", { part: key })}
          voiceLanguage={language}
          onChange={(html) => onChange({ answer: html })}
          imageUpload={imageUpload}
        />
      )}
    </div>
  );
}

function SubmitButton({
  count,
  submitTarget,
  publish,
}: {
  count: number;
  submitTarget: "bank" | "library";
  publish: boolean;
}) {
  const t = useT();
  const { pending } = useFormStatus();
  const label =
    submitTarget === "library"
      ? t.plural(count, {
          one: "Add {count} question to my library",
          other: "Add {count} questions to my library",
        })
      : publish
        ? t.plural(count, {
            one: "Add {count} question as published",
            other: "Add {count} questions as published",
          })
        : t.plural(count, {
            one: "Add {count} question as drafts",
            other: "Add {count} questions as drafts",
          });

  return (
    <Button
      type="submit"
      variant="brand"
      className="w-full"
      disabled={pending || count === 0}
    >
      {pending ? <Loader2 className="animate-spin" /> : <Plus />}
      {pending ? t("Adding questions…") : label}
    </Button>
  );
}
