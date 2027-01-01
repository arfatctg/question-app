"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FilePlus2,
  Loader2,
  Plus,
} from "lucide-react";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  addLibraryQuestionsToPapers,
  loadLibraryPaperTargets,
  type AddToPapersTarget,
  type AddedPaper,
  type LibraryExamTarget,
  type LibraryTargetGroup,
  type SkippedGroup,
} from "@/lib/library-actions";
import {
  addExtractionQuestionsToPapers,
  loadExtractionPaperTargets,
  type ExtractionPlacementInput,
} from "@/lib/tenant-question-actions";
import { useLocale, useT } from "@/i18n/client";
import { formatDate } from "@/i18n/format";
import { EXAM_STATUS_LABEL } from "@/lib/exam-status";
import type { Locale } from "@/i18n/locales";
import type { MessageKey, Translate } from "@/i18n/translate";

const SKIP = "__skip__";

const PAPER_STATUS_LABEL = {
  DRAFT: "Draft",
  IN_PROGRESS: "In progress",
  COMPLETE: "Complete",
  FINALIZED: "Finalised",
} satisfies Record<string, MessageKey>;

const EXAM_BADGE = {
  SCHEDULED: "outline",
  RUNNING: "brand",
  COMPLETED: "success",
  ARCHIVED: "muted",
} as const;

type Choice = {
  mode: "paper" | "create" | "skip";
  paperId: string | null;
  setName: string;
};

type Step = "exam" | "targets" | "done";

type GroupResult = {
  added: number;
  skipped: number;
  papers: AddedPaper[];
  skippedGroups: SkippedGroup[];
  savedToLibrary: boolean;
};

/** A scanned paper's questions, saved as they are placed in the paper. */
export type ScanPlacement = {
  jobId: string;
  classId: string;
  classSubjectId: string;
  /** The chapter each drafted question is filed under, when the review set one. */
  placements?: ExtractionPlacementInput;
};

function statusLabel(t: Translate, status: string) {
  const key = PAPER_STATUS_LABEL[status as keyof typeof PAPER_STATUS_LABEL] as
    | MessageKey
    | undefined;
  return key ? t(key) : status;
}

/**
 * The slots a group's questions may go into. MCQ questions can also be filed
 * under a CQ paper, which prints them under their own MCQ heading.
 */
function slotsForGroup(
  exam: LibraryExamTarget | undefined,
  group: LibraryTargetGroup,
) {
  if (!exam) return [];
  const same = exam.slots.filter(
    (slot) =>
      slot.classId === group.classId &&
      slot.subjectId === group.subjectId &&
      slot.paperType === group.type,
  );
  if (group.type !== "MCQ") return same;
  return [
    ...same,
    ...exam.slots.filter(
      (slot) =>
        slot.classId === group.classId &&
        slot.subjectId === group.subjectId &&
        slot.paperType === "CQ",
    ),
  ];
}

/** The slot a new paper is created in; the group's own type comes first. */
function slotForGroup(exam: LibraryExamTarget | undefined, group: LibraryTargetGroup) {
  return slotsForGroup(exam, group)[0];
}

export function AddToPaperDialog({
  open,
  questionIds,
  classId,
  scan,
  onClose,
  onDone,
}: {
  open: boolean;
  questionIds: string[];
  /** The class being browsed, so shared questions go into its papers. */
  classId?: string;
  /** Set when the questions are extracted drafts of a scan, not stored rows. */
  scan?: ScanPlacement;
  onClose: () => void;
  onDone: () => void;
}) {
  const router = useRouter();
  const t = useT();
  const locale = useLocale();
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [groups, setGroups] = React.useState<LibraryTargetGroup[]>([]);
  const [exams, setExams] = React.useState<LibraryExamTarget[]>([]);
  const [step, setStep] = React.useState<Step>("exam");
  const [examId, setExamId] = React.useState<string | null>(null);
  const [choices, setChoices] = React.useState<Record<string, Choice>>({});
  const [result, setResult] = React.useState<GroupResult | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [addToLibrary, setAddToLibrary] = React.useState(true);

  const idsKey = questionIds.join(",");
  // The progress of this dialog must survive the parent's re-render after
  // router.refresh(), so depend on the scan's fields, never its object identity.
  const isScan = Boolean(scan);
  const scanJobId = scan?.jobId ?? "";
  const scanClassId = scan?.classId ?? "";
  const scanClassSubjectId = scan?.classSubjectId ?? "";

  React.useEffect(() => {
    if (!open || !idsKey) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setStep("exam");
    setExamId(null);
    setChoices({});
    setResult(null);
    setAddToLibrary(true);

    const request = isScan
      ? loadExtractionPaperTargets({
          jobId: scanJobId,
          questionIds: idsKey.split(","),
          classId: scanClassId,
          classSubjectId: scanClassSubjectId,
        })
      : loadLibraryPaperTargets(idsKey.split(","), classId || undefined);

    request
      .then((response) => {
        if (cancelled) return;
        if (!response.ok) {
          setError(response.error);
          setGroups([]);
          setExams([]);
          return;
        }
        setGroups(response.groups);
        setExams(response.exams);
      })
      .catch(() => setError(t("Could not load papers. Try again.")))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    open,
    idsKey,
    classId,
    isScan,
    scanJobId,
    scanClassId,
    scanClassSubjectId,
    t,
  ]);

  const exam = exams.find((row) => row.id === examId);

  function chooseExam(next: LibraryExamTarget) {
    const initial: Record<string, Choice> = {};
    for (const group of groups) {
      const slots = slotsForGroup(next, group);
      if (slots.length === 0) {
        initial[group.key] = { mode: "skip", paperId: null, setName: "" };
        continue;
      }
      const paper = slots.flatMap((slot) => slot.papers)[0];
      initial[group.key] = paper
        ? { mode: "paper", paperId: paper.id, setName: "" }
        : { mode: "create", paperId: null, setName: "" };
    }
    setChoices(initial);
    setExamId(next.id);
    setError(null);
    setStep("targets");
  }

  function patchChoice(key: string, update: Partial<Choice>) {
    setChoices((current) => ({
      ...current,
      [key]: {
        ...(current[key] ?? { mode: "skip", paperId: null, setName: "" }),
        ...update,
      },
    }));
  }

  const questionCount = groups.reduce(
    (sum, group) =>
      choices[group.key]?.mode === "skip" || !choices[group.key]
        ? sum
        : sum + group.questions.length,
    0,
  );

  function buildTargets(): AddToPapersTarget[] {
    const targets: AddToPapersTarget[] = [];
    for (const group of groups) {
      const choice = choices[group.key];
      if (!choice || choice.mode === "skip") continue;
      if (choice.mode === "paper" && choice.paperId) {
        targets.push({ key: group.key, paperId: choice.paperId });
        continue;
      }
      const slot = slotForGroup(exam, group);
      if (!slot) continue;
      targets.push({
        key: group.key,
        slotId: slot.id,
        setName: choice.setName.trim() || null,
      });
    }
    return targets;
  }

  async function handleConfirm() {
    const targets = buildTargets();
    if (targets.length === 0) {
      setError(t("Choose at least one paper, or close the dialog."));
      return;
    }

    setBusy(true);
    setError(null);
    try {
      if (scan) {
        const response = await addExtractionQuestionsToPapers({
          jobId: scanJobId,
          questionIds: idsKey.split(","),
          classId: scanClassId,
          classSubjectId: scanClassSubjectId,
          targets,
          addToLibrary,
          placements: scan.placements,
        });
        if (!response.ok) {
          setError(response.error);
          return;
        }
        setResult({
          added: response.added,
          skipped: response.skipped,
          papers: response.papers,
          skippedGroups: response.skippedGroups,
          savedToLibrary: response.savedToLibrary,
        });
      } else {
        const response = await addLibraryQuestionsToPapers({
          questionIds: idsKey.split(","),
          targets,
          classId: classId || null,
        });
        if (!response.ok) {
          setError(response.error);
          return;
        }
        setResult({
          added: response.added,
          skipped: response.skipped,
          papers: response.papers,
          skippedGroups: response.skippedGroups,
          savedToLibrary: true,
        });
      }
      setStep("done");
      router.refresh();
    } catch {
      setError(t("Could not add the questions. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="flex max-h-[88vh] w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="shrink-0 border-b border-border/60 bg-gradient-to-b from-surface/60 to-white px-6 py-4 pr-12">
          <DialogTitle className="text-lg font-bold tracking-tight">
            {t("Add to paper")}
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-sm">
            {step === "exam"
              ? t(
                  "Choose the exam these questions belong to. Only open exams with a slot for these subjects are listed.",
                )
              : step === "targets"
                ? t(
                    "Pick the paper, or the set, each subject's questions go into.",
                  )
                : t("Your questions are in the papers below.")}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-6 py-4">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {t("Finding matching papers…")}
          </div>
        ) : groups.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">
            {error ?? t("No questions selected.")}
          </p>
        ) : step === "exam" ? (
          <ExamPicker
            exams={exams}
            onPick={chooseExam}
            t={t}
            locale={locale}
          />
        ) : step === "targets" && exam ? (
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/60 bg-surface/60 px-3.5 py-2.5">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="truncate text-sm font-semibold">{exam.name}</span>
                <Badge variant={EXAM_BADGE[exam.status]}>
                  {t.text(EXAM_STATUS_LABEL[exam.status])}
                </Badge>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setStep("exam");
                  setExamId(null);
                  setError(null);
                }}
                disabled={busy}
              >
                <ArrowLeft />
                {t("Change exam")}
              </Button>
            </div>

            {scan ? (
              <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-brand/25 bg-brand-50/35 p-3.5 transition hover:border-brand/40">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 shrink-0 accent-brand-700"
                  checked={addToLibrary}
                  onChange={(event) => setAddToLibrary(event.target.checked)}
                  disabled={busy}
                />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-semibold">
                    {t("Also save to My Library")}
                  </span>
                  <span className="text-xs leading-relaxed text-muted-foreground">
                    {t(
                      "Untick to keep these questions only in the papers. Questions no paper uses are removed after 30 days.",
                    )}
                  </span>
                </span>
              </label>
            ) : null}

            {groups.map((group) => {
              const slots = slotsForGroup(exam, group);
              const papers = slots.flatMap((slot) => slot.papers);
              const choice = choices[group.key];
              const selectedPaper = papers.find(
                (paper) => paper.id === choice?.paperId,
              );
              return (
                <div
                  key={group.key}
                  className="flex min-w-0 flex-col gap-3 overflow-hidden rounded-2xl border border-border/70 bg-white p-4 shadow-2xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">
                      {group.className} · {group.subjectName}
                    </span>
                    <Badge variant="outline">
                      {group.type === "GROUP" ? group.type : t(group.type)}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {t.plural(group.questions.length, {
                        one: "{count} question",
                        other: "{count} questions",
                      })}
                    </span>
                  </div>

                  <ul className="flex min-w-0 flex-col gap-1">
                    {group.questions.slice(0, 3).map((question) => (
                      <li
                        key={question.id}
                        className="line-clamp-1 break-all text-xs text-muted-foreground"
                      >
                        — <MathText text={question.excerpt || t("Untitled question")} />
                      </li>
                    ))}
                    {group.questions.length > 3 ? (
                      <li className="text-xs text-muted-foreground">
                        {t("and {count} more", {
                          count: group.questions.length - 3,
                        })}
                      </li>
                    ) : null}
                  </ul>

                  {slots.length === 0 ? (
                    <div className="rounded-xl bg-[#fbf0dc] px-3 py-2 text-xs text-[#7a4a00]">
                      {t(
                        "This exam has no {type} slot for {subject} — these questions will be skipped.",
                        {
                          type:
                            group.type === "GROUP"
                              ? group.type
                              : t(group.type),
                          subject: group.subjectName,
                        },
                      )}
                    </div>
                  ) : papers.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-xs font-medium">
                        {t("Destination")}
                      </span>
                      <Select
                        value={
                          choice?.mode === "skip" ? SKIP : (choice?.paperId ?? SKIP)
                        }
                        onValueChange={(value) =>
                          value === SKIP
                            ? patchChoice(group.key, {
                                mode: "skip",
                                paperId: null,
                              })
                            : patchChoice(group.key, {
                                mode: "paper",
                                paperId: value,
                              })
                        }
                      >
                        <SelectTrigger className="h-10 rounded-xl px-3 text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {papers.map((paper) => (
                            <SelectItem key={paper.id} value={paper.id}>
                              {paper.title} · {statusLabel(t, paper.status)} (
                              {paper.itemCount})
                            </SelectItem>
                          ))}
                          <SelectItem value={SKIP}>
                            {t("Skip this group")}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                      {selectedPaper ? (
                        <p className="text-xs text-muted-foreground">
                          {selectedPaper.alreadyInPaper > 0
                            ? t(
                                "{count} of these will be skipped — already in the paper.",
                                { count: selectedPaper.alreadyInPaper },
                              )
                            : t.plural(
                                selectedPaper.itemCount,
                                {
                                  one: "Adds to {title}, which has {count} item.",
                                  other: "Adds to {title}, which has {count} items.",
                                },
                                { title: selectedPaper.title },
                              )}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2 rounded-xl bg-surface/70 p-3">
                      <p className="text-xs text-muted-foreground">
                        {t(
                          "No paper has been created for this slot yet. Create one now, or skip these questions.",
                        )}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant={
                            choice?.mode === "create" ? "brand" : "outline"
                          }
                          onClick={() =>
                            patchChoice(group.key, { mode: "create" })
                          }
                        >
                          <FilePlus2 />
                          {t("Create paper")}
                        </Button>
                        <Button
                          size="sm"
                          variant={choice?.mode === "skip" ? "brand" : "outline"}
                          onClick={() =>
                            patchChoice(group.key, {
                              mode: "skip",
                              paperId: null,
                            })
                          }
                        >
                          {t("Skip this group")}
                        </Button>
                      </div>
                      {choice?.mode === "create" ? (
                        <div className="flex flex-col gap-1.5">
                          <span className="text-xs font-medium">
                            {t("Set name (optional)")}
                          </span>
                          <Input
                            value={choice.setName}
                            maxLength={40}
                            onChange={(event) =>
                              patchChoice(group.key, {
                                setName: event.target.value,
                              })
                            }
                            placeholder={t("Set A")}
                          />
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              );
            })}

            {error ? (
              <p className="text-xs text-danger" role="alert">
                {error}
              </p>
            ) : null}
          </div>
        ) : step === "done" && result ? (
          <div className="flex flex-col gap-3">
            {result.papers.length > 0 ? (
              result.papers.map((paper) => (
                <div
                  key={paper.paperId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 p-4"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <CheckCircle2 className="size-4 text-brand-700" />
                      {paper.className} · {paper.subjectName}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {paper.title} ·{" "}
                      {t("{added} added", { added: paper.added })}
                      {paper.skipped > 0
                        ? ` · ${t("{count} already there", {
                            count: paper.skipped,
                          })}`
                        : ""}
                    </span>
                  </div>
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/papers/${paper.paperId}/edit`}>
                      {t("Open paper")}
                      <ArrowRight />
                    </Link>
                  </Button>
                </div>
              ))
            ) : (
              <p className="py-2 text-sm text-muted-foreground">
                {t("No questions were added.")}
              </p>
            )}
            {result.savedToLibrary === false && result.added > 0 ? (
              <div className="rounded-xl bg-surface/70 px-3 py-2 text-xs text-muted-foreground">
                {t(
                  "These questions stay out of My Library. Questions no paper uses are removed after 30 days.",
                )}
              </div>
            ) : null}
            {result.skippedGroups.length > 0 ? (
              <div className="rounded-xl bg-[#fbf0dc] px-3 py-2 text-xs text-[#7a4a00]">
                <p className="font-medium">{t("Skipped — not in the exam")}</p>
                <ul className="mt-1 flex flex-col gap-0.5">
                  {result.skippedGroups.map((group) => (
                    <li key={`${group.className}:${group.subjectName}:${group.type}`}>
                      {group.className} · {group.subjectName}{" "}
                      {t(group.type)} —{" "}
                      {t.plural(group.count, {
                        one: "{count} question",
                        other: "{count} questions",
                      })}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
        </div>

        <DialogFooter className="shrink-0 gap-2 border-t border-border/60 bg-white/95 px-6 py-3.5 backdrop-blur-sm">
          {step === "done" ? (
            <Button variant="brand" onClick={onDone}>
              {t("Done")}
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={onClose} disabled={busy}>
                {t("Cancel")}
              </Button>
              {step === "targets" ? (
                <Button
                  variant="brand"
                  onClick={() => void handleConfirm()}
                  disabled={busy || questionCount === 0}
                >
                  {busy ? <Loader2 className="animate-spin" /> : <Plus />}
                  {t.plural(questionCount, {
                    one: "Add {count} question",
                    other: "Add {count} questions",
                  })}
                </Button>
              ) : null}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ExamPicker({
  exams,
  onPick,
  t,
  locale,
}: {
  exams: LibraryExamTarget[];
  onPick: (exam: LibraryExamTarget) => void;
  t: Translate;
  locale: Locale;
}) {
  if (exams.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-center">
        <p className="text-sm text-muted-foreground">
          {t("No open exam includes these subjects.")}
        </p>
        <Button asChild variant="outline" size="sm">
          <Link href="/exams">{t("Go to exams")}</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {exams.map((exam) => {
        const dates =
          exam.startDate || exam.endDate
            ? [
                exam.startDate ? formatDate(locale, exam.startDate) : null,
                exam.endDate ? formatDate(locale, exam.endDate) : null,
              ]
                .filter(Boolean)
                .join(" – ")
            : t("No dates");
        return (
          <button
            key={exam.id}
            type="button"
            onClick={() => onPick(exam)}
            className="flex w-full flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/70 px-4 py-3 text-left transition-colors hover:border-brand-300 hover:bg-surface/70"
          >
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate text-sm font-medium">{exam.name}</span>
              <span className="text-xs text-muted-foreground">{dates}</span>
            </span>
            <span className="flex items-center gap-2">
              <Badge variant={EXAM_BADGE[exam.status]}>
                {t.text(EXAM_STATUS_LABEL[exam.status])}
              </Badge>
              <ArrowRight className="size-4 text-muted-foreground" />
            </span>
          </button>
        );
      })}
    </div>
  );
}
