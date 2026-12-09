"use client";

import * as React from "react";
import Link from "next/link";
import { Loader2, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useT } from "@/i18n/client";
import type { Translate } from "@/i18n/translate";
import { emptyActionState, type ActionState } from "@/lib/form-state";
import {
  BOX_ITEM_COUNTS,
  LETTER_MODES,
  effectiveGenerationAmount,
  essayTypeMarks,
  MAX_GENERATION_AMOUNT,
  MAX_GENERATION_TOTAL,
  MIN_GENERATION_AMOUNT,
  totalGenerationAmount,
  type AmountMode,
  type DifficultyChoice,
  type GenerationType,
  type LetterMode,
} from "@/lib/generation-request";
import { cn } from "@/lib/utils";

type SourceClass = { id: string; name: string; nameBn: string };

type SourceSubject = {
  classSubjectId: string;
  name: string;
  nameBn: string | null;
};

type SourceChapter = {
  id: string;
  title: string;
  titleBn: string | null;
  /** Book mode only. */
  pageCount?: number;
  bookTitle?: string;
  /** Curriculum mode only. */
  lessonCount?: number;
  lessons?: SourceLesson[];
};

type SourceLesson = { id: string; title: string; titleBn: string | null };

type SourceQuestionType = {
  key: string;
  label: string;
  labelBn: string;
  instruction: string;
  instructionBn: string;
  shape: "pair" | "topic" | "mcq" | "matching" | "table" | "parts";
  perItemMarks: number;
  defaultChoose: number;
  defaultSelected?: boolean;
};

type GenerationLanguage = "BN" | "EN" | "MIXED";

export type GenerationQuotaSummary = {
  questions: { used: number; limit: number | null };
  runs: { used: number; limit: number | null };
  resetsOn: string;
};

export type GenerationRunSummary = {
  id: string;
  label: string;
  type: GenerationType;
  /** The registry types a curriculum run wrote; absent on older jobs. */
  types?: { key: string; label: string; labelBn: string }[];
  questions: number;
  status: "SUCCEEDED" | "FAILED" | "PROCESSING";
  when: string;
  source: "book" | "curriculum";
  webSearch: boolean;
};

export type GenerateAction = (
  state: ActionState,
  formData: FormData,
) => Promise<ActionState>;

const STATUS_BADGE = {
  SUCCEEDED: "success",
  FAILED: "danger",
  PROCESSING: "warning",
} as const;

const STATUS_LABEL = {
  SUCCEEDED: "Ready to review",
  FAILED: "Failed",
  PROCESSING: "Running",
} as const;

const TYPE_OPTIONS: { value: GenerationType; label: string }[] = [
  { value: "CQ", label: "CQ" },
  { value: "MCQ", label: "MCQ" },
];

const LANGUAGE_OPTIONS: { value: GenerationLanguage; label: string }[] = [
  { value: "BN", label: "বাংলা" },
  { value: "EN", label: "English" },
  { value: "MIXED", label: "Mixed" },
];

const DIFFICULTY_OPTIONS: { value: DifficultyChoice; label: string }[] = [
  { value: "AUTO", label: "Auto" },
  { value: "EASY", label: "Easy" },
  { value: "MEDIUM", label: "Medium" },
  { value: "HARD", label: "Hard" },
];

const AMOUNT_MODE_OPTIONS: { value: AmountMode; label: string }[] = [
  { value: "total", label: "Total" },
  { value: "perChapter", label: "Per chapter" },
];

/** Registered types whose paper form is a box of words with lettered gaps. */
function isBoxType(key: string) {
  return key === "gap_fill_words" || key === "right_form_of_verbs_box";
}

/** The letter type writes either an informal letter or a formal application. */
function isLetterType(key: string) {
  return key.trim().toLowerCase().replace(/[\s-]+/g, "_") === "letter";
}

const LETTER_MODE_LABELS = {
  letter: "Letter",
  application: "Application",
} as const satisfies Record<LetterMode, string>;

function labelFor(title: string, titleBn: string | null) {
  return titleBn && titleBn !== title ? `${titleBn} · ${title}` : title;
}

function quotaLine(t: Translate, quota: GenerationQuotaSummary) {
  const part = (state: { used: number; limit: number | null }, unit: string) => {
    if (state.limit === null) return t("Unlimited {unit}", { unit });
    const left = Math.max(0, state.limit - state.used);
    return t("{left} of {limit} {unit} left", {
      left,
      limit: state.limit,
      unit,
    });
  };
  return `${part(quota.runs, t("runs"))} · ${part(quota.questions, t("questions"))} · ${t("resets {date}", { date: quota.resetsOn })}`;
}

export function GeneratePanel({
  mode = "book",
  sourcesUrl,
  action,
  reviewBase,
  quota,
  recent,
  title,
  description,
  webSearchAvailable = false,
  webSearchReason,
}: {
  mode?: "book" | "curriculum";
  sourcesUrl: string;
  action: GenerateAction;
  reviewBase: string;
  quota: GenerationQuotaSummary | null;
  recent: GenerationRunSummary[];
  title?: string;
  description?: string;
  webSearchAvailable?: boolean;
  webSearchReason?: string | null;
}) {
  const t = useT();
  const curriculum = mode === "curriculum";
  const [state, formAction, pending] = React.useActionState(
    action,
    emptyActionState,
  );

  const [classes, setClasses] = React.useState<SourceClass[]>([]);
  const [subjects, setSubjects] = React.useState<SourceSubject[]>([]);
  const [chapters, setChapters] = React.useState<SourceChapter[]>([]);
  const [questionTypes, setQuestionTypes] = React.useState<SourceQuestionType[]>(
    [],
  );
  const [classId, setClassId] = React.useState("");
  const [classSubjectId, setClassSubjectId] = React.useState("");
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [selectedLessons, setSelectedLessons] = React.useState<Set<string>>(
    new Set(),
  );
  const [type, setType] = React.useState<GenerationType>("CQ");
  const [amount, setAmount] = React.useState("10");
  const [selectedTypes, setSelectedTypes] = React.useState<Set<string>>(
    new Set(),
  );
  const [typeAmounts, setTypeAmounts] = React.useState<Record<string, string>>(
    {},
  );
  const [typeItems, setTypeItems] = React.useState<Record<string, string>>({});
  const [typeLetterModes, setTypeLetterModes] = React.useState<
    Record<string, LetterMode>
  >({});
  const [amountMode, setAmountMode] = React.useState<AmountMode>("total");
  const [loadingCouncils, setLoadingCouncils] = React.useState(false);
  const [loadingChapters, setLoadingChapters] = React.useState(false);
  const [language, setLanguage] = React.useState<GenerationLanguage>("BN");
  const [difficulty, setDifficulty] = React.useState<DifficultyChoice>("AUTO");
  const [webSearch, setWebSearch] = React.useState(webSearchAvailable);

  React.useEffect(() => {
    let cancelled = false;
    fetch(sourcesUrl)
      .then((response) => (response.ok ? response.json() : Promise.reject()))
      .then((data: { classes?: SourceClass[] }) => {
        if (!cancelled) setClasses(data.classes ?? []);
      })
      .catch(() => {
        if (!cancelled) setClasses([]);
      });
    return () => {
      cancelled = true;
    };
  }, [sourcesUrl]);

  React.useEffect(() => {
    if (!classId) {
      setSubjects([]);
      return;
    }
    let cancelled = false;
    setLoadingCouncils(true);
    fetch(`${sourcesUrl}?classId=${encodeURIComponent(classId)}`)
      .then((response) => (response.ok ? response.json() : Promise.reject()))
      .then((data: { subjects?: SourceSubject[] }) => {
        if (!cancelled) setSubjects(data.subjects ?? []);
      })
      .catch(() => {
        if (!cancelled) setSubjects([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingCouncils(false);
      });
    return () => {
      cancelled = true;
    };
  }, [classId, sourcesUrl]);

  React.useEffect(() => {
    if (!classSubjectId) {
      setChapters([]);
      setQuestionTypes([]);
      setSelectedTypes(new Set());
      setTypeAmounts({});
      setTypeItems({});
      setTypeLetterModes({});
      return;
    }
    let cancelled = false;
    setLoadingChapters(true);
    fetch(`${sourcesUrl}?classSubjectId=${encodeURIComponent(classSubjectId)}`)
      .then((response) => (response.ok ? response.json() : Promise.reject()))
      .then(
        (data: {
          chapters?: SourceChapter[];
          questionTypes?: SourceQuestionType[];
        }) => {
          if (cancelled) return;
          setChapters(data.chapters ?? []);
          const types = curriculum ? (data.questionTypes ?? []) : [];
          setQuestionTypes(types);
          const defaults = types.filter((item) => item.defaultSelected);
          setSelectedTypes(
            new Set((defaults.length > 0 ? defaults : types).map((item) => item.key)),
          );
          setTypeItems(
            Object.fromEntries(
              types.map((item) => [item.key, String(BOX_ITEM_COUNTS[1])]),
            ),
          );
          setTypeLetterModes(
            Object.fromEntries(
              types.map((item) => [item.key, "letter" as LetterMode]),
            ),
          );
          setTypeAmounts(
            Object.fromEntries(
              types.map((item) => [
                item.key,
                String(
                  Math.min(
                    MAX_GENERATION_AMOUNT,
                    Math.max(MIN_GENERATION_AMOUNT, item.defaultChoose || 5),
                  ),
                ),
              ]),
            ),
          );
        },
      )
      .catch(() => {
        if (!cancelled) {
          setChapters([]);
          setQuestionTypes([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingChapters(false);
      });
    return () => {
      cancelled = true;
    };
  }, [classSubjectId, curriculum, sourcesUrl]);

  const enabled = curriculum
    ? chapters
    : chapters.filter((chapter) => (chapter.pageCount ?? 0) > 0);
  const enabledIds = enabled.map((chapter) => chapter.id);
  const enabledLessons = curriculum
    ? enabled.flatMap((chapter) => chapter.lessons ?? [])
    : [];
  const selectedEnabled = enabledIds.filter((id) => selected.has(id));
  const allSelected =
    enabledIds.length > 0 && selectedEnabled.length === enabledIds.length;
  const partlySelected =
    selectedEnabled.length > 0 && !allSelected;

  const amountNumber = Number(amount);
  const amountValid =
    Number.isInteger(amountNumber) &&
    amountNumber >= MIN_GENERATION_AMOUNT &&
    amountNumber <= MAX_GENERATION_AMOUNT;
  const perChapter = curriculum && amountMode === "perChapter";
  const effectiveAmount = Number.isNaN(amountNumber)
    ? amountNumber
    : effectiveGenerationAmount(
        amountNumber,
        perChapter ? "perChapter" : "total",
        selectedEnabled.length,
      );

  const selectedSubjectName =
    subjects.find((item) => item.classSubjectId === classSubjectId)?.name ?? "";

  // Curriculum runs with a configured registry pick types and a count each.
  const typedMode = curriculum && questionTypes.length > 0;
  const chosenTypes = questionTypes.filter((item) =>
    selectedTypes.has(item.key),
  );
  const typeSelections = chosenTypes.map((item) => ({
    key: item.key,
    amount: Number(typeAmounts[item.key]),
  }));
  const typedAmountValid =
    typeSelections.length > 0 &&
    typeSelections.every(
      (selection) =>
        Number.isInteger(selection.amount) &&
        selection.amount >= MIN_GENERATION_AMOUNT &&
        selection.amount <= MAX_GENERATION_AMOUNT,
    );
  const typedBase = typedAmountValid
    ? typeSelections.reduce((sum, selection) => sum + selection.amount, 0)
    : 0;
  const typedTotal =
    typedMode && typedAmountValid
      ? totalGenerationAmount(
          typeSelections,
          perChapter ? "perChapter" : "total",
          selectedEnabled.length,
        )
      : 0;
  const typedOverCap = typedTotal > MAX_GENERATION_TOTAL;
  const typedAllSelected =
    questionTypes.length > 0 && chosenTypes.length === questionTypes.length;
  const typedPartlySelected = chosenTypes.length > 0 && !typedAllSelected;

  const canGenerate =
    classSubjectId !== "" &&
    selectedEnabled.length > 0 &&
    (typedMode ? typedAmountValid && !typedOverCap : amountValid);

  function lessonsOf(chapter: SourceChapter) {
    return curriculum ? (chapter.lessons ?? []) : [];
  }

  function chapterChecked(chapter: SourceChapter) {
    const lessons = lessonsOf(chapter);
    if (lessons.length === 0) return selected.has(chapter.id);
    return lessons.every((lesson) => selectedLessons.has(lesson.id));
  }

  function chapterPartlyChecked(chapter: SourceChapter) {
    const lessons = lessonsOf(chapter);
    if (lessons.length === 0) return false;
    const picked = lessons.filter((lesson) =>
      selectedLessons.has(lesson.id),
    ).length;
    return picked > 0 && picked < lessons.length;
  }

  function changeClass(next: string) {
    setClassId(next);
    setSubjects([]);
    setClassSubjectId("");
    setChapters([]);
    setSelected(new Set());
    setSelectedLessons(new Set());
  }

  function changeSubject(next: string) {
    setClassSubjectId(next);
    setChapters([]);
    setSelected(new Set());
    setSelectedLessons(new Set());
  }

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleChapter(chapter: SourceChapter) {
    const lessons = lessonsOf(chapter);
    if (lessons.length === 0) {
      toggle(chapter.id);
      return;
    }
    const turningOff = chapterChecked(chapter);
    const nextLessons = new Set(selectedLessons);
    for (const lesson of lessons) {
      if (turningOff) nextLessons.delete(lesson.id);
      else nextLessons.add(lesson.id);
    }
    const nextChapters = new Set(selected);
    if (turningOff) nextChapters.delete(chapter.id);
    else nextChapters.add(chapter.id);
    setSelectedLessons(nextLessons);
    setSelected(nextChapters);
  }

  function toggleLesson(chapter: SourceChapter, lessonId: string) {
    const nextLessons = new Set(selectedLessons);
    if (nextLessons.has(lessonId)) nextLessons.delete(lessonId);
    else nextLessons.add(lessonId);
    const anyLeft = lessonsOf(chapter).some((lesson) =>
      nextLessons.has(lesson.id),
    );
    const nextChapters = new Set(selected);
    if (anyLeft) nextChapters.add(chapter.id);
    else nextChapters.delete(chapter.id);
    setSelectedLessons(nextLessons);
    setSelected(nextChapters);
  }

  function toggleAll() {
    if (allSelected) {
      setSelected(new Set());
      setSelectedLessons(new Set());
      return;
    }
    setSelected(new Set(enabledIds));
    setSelectedLessons(
      new Set(enabledLessons.map((lesson) => lesson.id)),
    );
  }

  function toggleType(key: string) {
    setSelectedTypes((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function setTypeAmount(key: string, value: string) {
    setTypeAmounts((current) => ({ ...current, [key]: value }));
  }

  function setTypeItemCount(key: string, value: string) {
    setTypeItems((current) => ({ ...current, [key]: value }));
  }

  function setTypeLetterMode(key: string, value: LetterMode) {
    setTypeLetterModes((current) => ({ ...current, [key]: value }));
  }

  function toggleAllTypes() {
    setSelectedTypes(
      typedAllSelected
        ? new Set()
        : new Set(questionTypes.map((item) => item.key)),
    );
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <Card>
        <CardHeader>
          <CardTitle>
            {title ??
              (curriculum
                ? t("Generate from the curriculum")
                : t("Generate from a textbook"))}
          </CardTitle>
          <CardDescription>
            {description ??
              (curriculum
                ? t(
                    "Pick a class, subject and chapters. The AI writes new questions from its own knowledge of the NCTB syllabus.",
                  )
                : t(
                    "The AI reads the text you already extracted from the chosen chapters and writes new questions. Nothing outside that text is used.",
                  ))}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={formAction} className="flex flex-col gap-5">
            {state.error ? (
              <p
                role="alert"
                className="rounded-2xl bg-[#fbe9e9] px-4 py-3 text-sm text-[#8a1f1f]"
              >
                {t.text(state.error)}
              </p>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">
                  {t("Class")}
                </span>
                <Select
                  value={classId}
                  onValueChange={changeClass}
                  disabled={pending}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("Select a class")} />
                  </SelectTrigger>
                  <SelectContent>
                    {classes.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {labelFor(item.name, item.nameBn)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">
                  {t("Subject")}
                </span>
                <Select
                  value={classSubjectId}
                  onValueChange={changeSubject}
                  disabled={!classId || loadingCouncils || pending}
                >
                  <SelectTrigger>
                    <SelectValue
                      placeholder={
                        !classId
                          ? t("Pick a class first")
                          : loadingCouncils
                            ? t("Loading subjects…")
                            : t("Select a subject")
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {subjects.map((item) => (
                      <SelectItem
                        key={item.classSubjectId}
                        value={item.classSubjectId}
                      >
                        {labelFor(item.name, item.nameBn)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-foreground">
                  {t("Chapters")}
                </span>
                {enabled.length > 0 ? (
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Checkbox
                      checked={allSelected}
                      indeterminate={partlySelected}
                      onCheckedChange={toggleAll}
                      disabled={pending}
                      aria-label={t("Select all chapters")}
                    />
                    <button
                      type="button"
                      onClick={toggleAll}
                      disabled={pending}
                      className="hover:text-foreground"
                    >
                      {allSelected ? t("Clear all") : t("Select all")}
                    </button>
                  </span>
                ) : null}
              </div>

              <div className="max-h-80 overflow-y-auto rounded-2xl border border-border">
                {!classSubjectId ? (
                  <p className="px-4 py-6 text-sm text-muted-foreground">
                    {t("Pick a class and subject to see its chapters.")}
                  </p>
                ) : loadingChapters ? (
                  <p className="px-4 py-6 text-sm text-muted-foreground">
                    {t("Loading chapters…")}
                  </p>
                ) : chapters.length === 0 ? (
                  <p className="px-4 py-6 text-sm text-muted-foreground">
                    {curriculum
                      ? t(
                          "This subject has no chapters yet. Add them in Taxonomy → Chapters & lessons.",
                        )
                      : t("This subject has no published book chapters yet.")}
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {chapters.map((chapter) => {
                      const available = curriculum
                        ? true
                        : (chapter.pageCount ?? 0) > 0;
                      const lessons = lessonsOf(chapter);
                      return (
                        <li
                          key={chapter.id}
                          className={cn(
                            "px-4 py-3 transition",
                            available ? "hover:bg-surface" : "opacity-60",
                          )}
                        >
                          <div className="flex items-start gap-3">
                            <Checkbox
                              checked={chapterChecked(chapter)}
                              indeterminate={chapterPartlyChecked(chapter)}
                              disabled={!available || pending}
                              onCheckedChange={() => toggleChapter(chapter)}
                              aria-label={labelFor(chapter.title, chapter.titleBn)}
                              className="mt-0.5"
                            />
                            <button
                              type="button"
                              onClick={() => toggleChapter(chapter)}
                              disabled={!available || pending}
                              className="flex min-w-0 flex-1 flex-col items-start text-left disabled:cursor-not-allowed"
                            >
                              <span className="text-sm font-medium">
                                {labelFor(chapter.title, chapter.titleBn)}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {curriculum
                                  ? chapter.lessonCount
                                    ? t.plural(chapter.lessonCount, {
                                        one: "{count} lesson",
                                        other: "{count} lessons",
                                      })
                                    : t("No lessons yet")
                                  : `${chapter.bookTitle} · ${
                                      available
                                        ? t.plural(chapter.pageCount ?? 0, {
                                            one: "{count} page",
                                            other: "{count} pages",
                                          })
                                        : t("No text yet")
                                    }`}
                              </span>
                            </button>
                          </div>

                          {lessons.length > 0 ? (
                            <ul className="mt-2 flex flex-col gap-1.5 pl-7">
                              {lessons.map((lesson) => (
                                <li key={lesson.id}>
                                  <label className="flex cursor-pointer items-start gap-2 text-sm text-muted-foreground hover:text-foreground">
                                    <Checkbox
                                      checked={selectedLessons.has(lesson.id)}
                                      disabled={pending}
                                      onCheckedChange={() =>
                                        toggleLesson(chapter, lesson.id)
                                      }
                                      className="mt-0.5"
                                      aria-label={labelFor(
                                        lesson.title,
                                        lesson.titleBn,
                                      )}
                                    />
                                    <span>
                                      {labelFor(lesson.title, lesson.titleBn)}
                                    </span>
                                  </label>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
              {selectedEnabled.length > 0 ? (
                <p className="text-xs text-muted-foreground">
                  {t.plural(selectedEnabled.length, {
                    one: "{count} chapter selected",
                    other: "{count} chapters selected",
                  })}
                  {curriculum && selectedLessons.size > 0
                    ? ` · ${t.plural(selectedLessons.size, {
                        one: "{count} lesson selected",
                        other: "{count} lessons selected",
                      })}`
                    : ""}
                </p>
              ) : null}
            </div>

            {typedMode ? (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">
                    {t("Question type")}
                  </span>
                  <span className="flex items-center gap-3 text-xs text-muted-foreground">
                    <span>
                      {t.plural(chosenTypes.length, {
                        one: "{count} type",
                        other: "{count} types",
                      })}
                    </span>
                    <span className="flex items-center gap-2">
                      <Checkbox
                        checked={typedAllSelected}
                        indeterminate={typedPartlySelected}
                        onCheckedChange={toggleAllTypes}
                        disabled={pending || questionTypes.length === 0}
                        aria-label={t("Select all question types")}
                      />
                      <button
                        type="button"
                        onClick={toggleAllTypes}
                        disabled={pending || questionTypes.length === 0}
                        className="hover:text-foreground"
                      >
                        {typedAllSelected ? t("Clear all") : t("Select all")}
                      </button>
                    </span>
                  </span>
                </div>
                <ul className="divide-y divide-border rounded-2xl border border-border">
                  {questionTypes.map((item) => {
                    const checked = selectedTypes.has(item.key);
                    const boxed = isBoxType(item.key);
                    const itemCount =
                      typeItems[item.key] ?? String(BOX_ITEM_COUNTS[1]);
                    const letterMode =
                      typeLetterModes[item.key] ?? ("letter" as LetterMode);
                    return (
                      <li
                        key={item.key}
                        className={cn(
                          "px-4 py-2.5",
                          checked ? "" : "opacity-60",
                        )}
                      >
                        <div className="flex items-center gap-3">
                          <Checkbox
                            checked={checked}
                            disabled={pending}
                            onCheckedChange={() => toggleType(item.key)}
                            aria-label={labelFor(item.label, item.labelBn)}
                          />
                          <button
                            type="button"
                            onClick={() => toggleType(item.key)}
                            disabled={pending}
                            className="flex min-w-0 flex-1 flex-col items-start text-left"
                          >
                            <span className="text-sm font-medium">
                              {labelFor(item.label, item.labelBn)}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {t.plural(essayTypeMarks(item, selectedSubjectName), {
                                one: "{count} mark each",
                                other: "{count} marks each",
                              })}
                            </span>
                          </button>
                          <Input
                            type="number"
                            inputMode="numeric"
                            min={MIN_GENERATION_AMOUNT}
                            max={MAX_GENERATION_AMOUNT}
                            value={typeAmounts[item.key] ?? ""}
                            onChange={(event) =>
                              setTypeAmount(item.key, event.target.value)
                            }
                            disabled={pending || !checked}
                            aria-label={labelFor(item.label, item.labelBn)}
                            className="w-20"
                          />
                        </div>
                        {boxed ? (
                          <div className="mt-2 flex flex-wrap items-center gap-2 pl-7">
                            <span className="text-xs text-muted-foreground">
                              {t("Words in the box")}
                            </span>
                            <div className="inline-flex rounded-full bg-surface p-1">
                              {BOX_ITEM_COUNTS.map((count) => {
                                const active = itemCount === String(count);
                                return (
                                  <button
                                    key={count}
                                    type="button"
                                    onClick={() =>
                                      setTypeItemCount(item.key, String(count))
                                    }
                                    disabled={pending || !checked}
                                    aria-pressed={active}
                                    aria-label={`${t(
                                      "Words in the box",
                                    )}: ${count}`}
                                    className={cn(
                                      "rounded-full px-3 py-1 text-xs transition",
                                      active
                                        ? "bg-white font-medium text-foreground shadow-sm"
                                        : "text-muted-foreground hover:text-foreground",
                                    )}
                                  >
                                    {count}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}
                        {isLetterType(item.key) ? (
                          <div className="mt-2 flex flex-wrap items-center gap-2 pl-7">
                            <span className="text-xs text-muted-foreground">
                              {t("What to write")}
                            </span>
                            <div className="inline-flex rounded-full bg-surface p-1">
                              {LETTER_MODES.map((mode) => {
                                const active = letterMode === mode;
                                return (
                                  <button
                                    key={mode}
                                    type="button"
                                    onClick={() =>
                                      setTypeLetterMode(item.key, mode)
                                    }
                                    disabled={pending || !checked}
                                    aria-pressed={active}
                                    aria-label={`${t("What to write")}: ${t(
                                      LETTER_MODE_LABELS[mode],
                                    )}`}
                                    className={cn(
                                      "rounded-full px-3 py-1 text-xs transition",
                                      active
                                        ? "bg-white font-medium text-foreground shadow-sm"
                                        : "text-muted-foreground hover:text-foreground",
                                    )}
                                  >
                                    {t(LETTER_MODE_LABELS[mode])}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
                {chosenTypes.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t("Choose at least one question type.")}
                  </p>
                ) : null}
                {typedOverCap ? (
                  <p className="text-xs text-[#8a1f1f]">
                    {t("Keep the run at {max} questions or fewer.", {
                      max: MAX_GENERATION_TOTAL,
                    })}
                  </p>
                ) : null}
              </div>
            ) : null}

            <div
              className={cn(
                "grid gap-4",
                typedMode ? "" : "sm:grid-cols-2",
              )}
            >
              {typedMode ? null : (
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-foreground">
                    {t("Question type")}
                  </span>
                  <div className="inline-flex w-fit rounded-full bg-surface p-1">
                    {TYPE_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setType(option.value)}
                        disabled={pending}
                        aria-pressed={type === option.value}
                        className={cn(
                          "rounded-full px-5 py-1.5 text-sm transition",
                          type === option.value
                            ? "bg-white font-medium text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {t(option.value)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">
                  {t("How many questions")}
                </span>
                {typedMode ? null : (
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={MIN_GENERATION_AMOUNT}
                      max={MAX_GENERATION_AMOUNT}
                      value={amount}
                      onChange={(event) => setAmount(event.target.value)}
                      disabled={pending}
                      aria-label={t("How many questions")}
                      className="w-24"
                    />
                    {[5, 10, 15].map((count) => (
                      <Button
                        key={count}
                        type="button"
                        variant={amountNumber === count ? "brand" : "outline"}
                        size="sm"
                        onClick={() => setAmount(String(count))}
                        disabled={pending}
                      >
                        {count}
                      </Button>
                    ))}
                  </div>
                )}
                {curriculum ? (
                  <>
                    <div className="mt-1 inline-flex w-fit rounded-full bg-surface p-1">
                      {AMOUNT_MODE_OPTIONS.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => setAmountMode(option.value)}
                          disabled={pending}
                          aria-pressed={amountMode === option.value}
                          className={cn(
                            "rounded-full px-4 py-1.5 text-sm transition",
                            amountMode === option.value
                              ? "bg-white font-medium text-foreground shadow-sm"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {t.text(option.label)}
                        </button>
                      ))}
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {typedMode
                        ? perChapter
                          ? t(
                              "{amount} × {chapters} = {questions} in this run.",
                              {
                                amount: typedBase,
                                chapters: t.plural(selectedEnabled.length, {
                                  one: "{count} chapter",
                                  other: "{count} chapters",
                                }),
                                questions: t.plural(typedTotal, {
                                  one: "{count} question",
                                  other: "{count} questions",
                                }),
                              },
                            )
                          : t("{count} questions in this run.", {
                              count: typedTotal,
                            })
                        : perChapter
                          ? t(
                              "{amount} × {chapters} = {questions} in this run.",
                              {
                                amount: amountNumber,
                                chapters: t.plural(selectedEnabled.length, {
                                  one: "{count} chapter",
                                  other: "{count} chapters",
                                }),
                                questions: t.plural(
                                  amountValid ? effectiveAmount : 0,
                                  {
                                    one: "{count} question",
                                    other: "{count} questions",
                                  },
                                ),
                              },
                            )
                          : t(
                              "The count is shared out across the chosen chapters.",
                            )}
                    </span>
                  </>
                ) : null}
              </div>
            </div>

            {curriculum ? (
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-foreground">
                    {t("Language")}
                  </span>
                  <div className="inline-flex w-fit rounded-full bg-surface p-1">
                    {LANGUAGE_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setLanguage(option.value)}
                        disabled={pending}
                        aria-pressed={language === option.value}
                        className={cn(
                          "rounded-full px-4 py-1.5 text-sm transition",
                          language === option.value
                            ? "bg-white font-medium text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {t.text(option.label)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-foreground">
                    {t("Difficulty")}
                  </span>
                  <div className="inline-flex w-fit rounded-full bg-surface p-1">
                    {DIFFICULTY_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setDifficulty(option.value)}
                        disabled={pending}
                        aria-pressed={difficulty === option.value}
                        className={cn(
                          "rounded-full px-4 py-1.5 text-sm transition",
                          difficulty === option.value
                            ? "bg-white font-medium text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {t.text(option.label)}
                      </button>
                    ))}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {difficulty === "AUTO"
                      ? t(
                          "Auto mixes easy, medium and hard questions across the set.",
                        )
                      : t("Every question is written at the {level} level.", {
                          level:
                            difficulty === "EASY"
                              ? t("easy")
                              : difficulty === "MEDIUM"
                                ? t("medium")
                                : t("hard"),
                        })}
                  </span>
                </div>

                <label className="flex items-start gap-2 text-sm">
                  <Checkbox
                    checked={webSearch}
                    onCheckedChange={() => setWebSearch((current) => !current)}
                    disabled={pending || !webSearchAvailable}
                    className="mt-0.5"
                  />
                  <span className="flex flex-col gap-0.5">
                    <span className="font-medium">{t("Use web search")}</span>
                    <span className="text-xs text-muted-foreground">
                      {webSearchAvailable
                        ? t(
                            "The AI checks current facts online before writing. Slower, and uses a little more of the provider's quota.",
                          )
                        : webSearchReason
                          ? t.text(webSearchReason)
                          : t(
                              "This provider cannot search the web, so the questions come from the model's own knowledge.",
                            )}
                    </span>
                  </span>
                </label>
              </div>
            ) : null}

            <input type="hidden" name="classId" value={classId} />
            <input type="hidden" name="classSubjectId" value={classSubjectId} />
            {typedMode ? (
              chosenTypes.map((item) => (
                <React.Fragment key={item.key}>
                  <input type="hidden" name="typeKey" value={item.key} />
                  <input
                    type="hidden"
                    name={`amount.${item.key}`}
                    value={typeAmounts[item.key] ?? ""}
                  />
                  {isBoxType(item.key) ? (
                    <input
                      type="hidden"
                      name={`items.${item.key}`}
                      value={
                        typeItems[item.key] ?? String(BOX_ITEM_COUNTS[1])
                      }
                    />
                  ) : null}
                  {isLetterType(item.key) ? (
                    <input
                      type="hidden"
                      name={`letterMode.${item.key}`}
                      value={typeLetterModes[item.key] ?? "letter"}
                    />
                  ) : null}
                </React.Fragment>
              ))
            ) : (
              <>
                <input type="hidden" name="type" value={type} />
                <input type="hidden" name="amount" value={amount} />
              </>
            )}
            {curriculum ? (
              <>
                <input type="hidden" name="language" value={language} />
                <input type="hidden" name="difficulty" value={difficulty} />
                <input type="hidden" name="amountMode" value={amountMode} />
                <input
                  type="hidden"
                  name="webSearch"
                  value={webSearch && webSearchAvailable ? "on" : ""}
                />
              </>
            ) : null}
            {selectedEnabled.map((id) => (
              <input key={id} type="hidden" name="chapterIds" value={id} />
            ))}
            {curriculum &&
              enabledLessons
                .filter((lesson) => selectedLessons.has(lesson.id))
                .map((lesson) => (
                  <input
                    key={lesson.id}
                    type="hidden"
                    name="lessonIds"
                    value={lesson.id}
                  />
                ))}

            {quota ? (
              <p className="text-xs text-muted-foreground">
                {quotaLine(t, quota)}
              </p>
            ) : null}

            <Button
              type="submit"
              variant="brand"
              disabled={pending || !canGenerate}
              className="w-full"
            >
              {pending ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Sparkles />
              )}
              {pending
                ? curriculum
                  ? t("Writing questions…")
                  : t("Reading the chapters and writing questions…")
                : typedMode
                  ? t("Generate {count} questions", { count: typedTotal })
                  : t("Generate {amount} {type} {questions}", {
                      amount: amountValid ? effectiveAmount : "",
                      type: t(type),
                      questions: t.plural(
                        effectiveAmount === 1 ? 1 : 2,
                        { one: "question", other: "questions" },
                      ),
                    })}
            </Button>

            {pending ? (
              <p className="text-center text-xs text-muted-foreground">
                {t("A long run can take a minute. Keep this page open.")}
              </p>
            ) : null}
          </form>
        </CardContent>
      </Card>

      <Card className="h-fit">
        <CardHeader>
          <CardTitle>{t("Recent runs")}</CardTitle>
          <CardDescription>
            {t("Every run is kept so you can review or re-read its questions.")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {recent.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("No generations yet.")}
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {recent.map((run) => (
                <li key={run.id}>
                  <Link
                    href={`${reviewBase}/${run.id}`}
                    className="flex flex-col gap-1 rounded-xl px-2 py-2.5 transition hover:bg-surface"
                  >
                    <span className="line-clamp-2 text-sm font-medium">
                      {run.label}
                    </span>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <Badge variant={STATUS_BADGE[run.status]}>
                        {t.text(STATUS_LABEL[run.status])}
                      </Badge>
                      <span>
                        {run.source === "curriculum"
                          ? t("Curriculum")
                          : t("Textbook")}{" "}
                        ·{" "}
                        {run.types?.length
                          ? run.types
                              .map((item) => item.labelBn || item.label)
                              .join(", ")
                          : t(run.type)}{" "}
                        · {run.questions || "—"}
                        {run.webSearch ? t(" · web") : ""}
                      </span>
                      <span>{run.when}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
