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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLocale, useT } from "@/i18n/client";
import { formatDate } from "@/i18n/format";
import type { Locale } from "@/i18n/locales";
import type { MessageKey, Translate } from "@/i18n/translate";
import { EXAM_STATUS_LABEL } from "@/lib/exam-status";
import type { ExamTarget } from "@/lib/paper-targets";
import {
  addPrimaryScanToPaper,
  loadPrimaryScanPaperTargets,
  type PrimaryScanPaperResult,
  type PrimaryScanSectionInput,
} from "@/lib/primary-scan-actions";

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

type Step = "exam" | "targets" | "done";

function statusLabel(t: Translate, status: string) {
  const key = PAPER_STATUS_LABEL[status as keyof typeof PAPER_STATUS_LABEL] as
    | MessageKey
    | undefined;
  return key ? t(key) : status;
}

/** Places the reviewed primary sections in a paper, optionally saving them too. */
export function PrimaryPaperDialog({
  open,
  jobId,
  sections,
  onClose,
  onDone,
}: {
  open: boolean;
  jobId: string;
  sections: PrimaryScanSectionInput[];
  onClose: () => void;
  onDone: (result: PrimaryScanPaperResult) => void;
}) {
  const router = useRouter();
  const t = useT();
  const locale = useLocale();
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [exams, setExams] = React.useState<ExamTarget[]>([]);
  const [className, setClassName] = React.useState("");
  const [subjectName, setSubjectName] = React.useState("");
  const [step, setStep] = React.useState<Step>("exam");
  const [examId, setExamId] = React.useState<string | null>(null);
  const [mode, setMode] = React.useState<"paper" | "create">("paper");
  const [paperId, setPaperId] = React.useState("");
  const [setName, setSetName] = React.useState("");
  const [saveToBank, setSaveToBank] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<PrimaryScanPaperResult | null>(null);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setStep("exam");
    setExamId(null);
    setPaperId("");
    setSetName("");
    setSaveToBank(true);
    setResult(null);

    loadPrimaryScanPaperTargets({ jobId })
      .then((response) => {
        if (cancelled) return;
        if (!response.ok) {
          setError(response.error);
          setExams([]);
          return;
        }
        setExams(response.exams);
        setClassName(response.className);
        setSubjectName(response.subjectName);
      })
      .catch(() => {
        if (!cancelled) setError(t("Could not load papers. Try again."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, jobId, t]);

  const exam = exams.find((row) => row.id === examId);
  const slot = exam?.slots.find((entry) => entry.paperType === "MIXED") ?? null;
  const itemCount = sections.reduce(
    (sum, section) => sum + section.items.length,
    0,
  );

  function chooseExam(next: ExamTarget) {
    const target = next.slots.find((entry) => entry.paperType === "MIXED");
    const paper = target?.papers[0];
    setMode(paper ? "paper" : "create");
    setPaperId(paper?.id ?? "");
    setSetName("");
    setExamId(next.id);
    setError(null);
    setStep("targets");
  }

  async function handleConfirm() {
    if (mode === "paper" && !paperId) {
      setError(t("Choose a paper first."));
      return;
    }
    if (mode === "create" && !slot) {
      setError(t("That paper slot is unavailable."));
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const response = await addPrimaryScanToPaper({
        jobId,
        sections,
        paperId: mode === "paper" ? paperId : null,
        slotId: mode === "create" ? (slot?.id ?? null) : null,
        setName: mode === "create" ? setName.trim() || null : null,
        saveToBank,
      });
      if (!response.ok) {
        setError(response.error ?? t("Could not add the sections. Try again."));
        return;
      }
      setResult(response);
      setStep("done");
      router.refresh();
    } catch {
      setError(t("Could not add the sections. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("Add to paper")}</DialogTitle>
          <DialogDescription>
            {step === "exam"
              ? t(
                  "Choose the exam these questions belong to. Only open exams with a slot for these subjects are listed.",
                )
              : step === "targets"
                ? t("Pick the paper these sections go into.")
                : t("Your sections are in the paper below.")}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {t("Finding matching papers…")}
          </div>
        ) : sections.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">
            {t("No sections selected.")}
          </p>
        ) : step === "exam" ? (
          <ExamPicker exams={exams} onPick={chooseExam} t={t} locale={locale} />
        ) : step === "targets" && exam ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface/70 px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">{exam.name}</span>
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

            <div className="flex flex-col gap-3 rounded-2xl border border-border/70 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">
                  {className} · {subjectName}
                </span>
                <Badge variant="outline">{t("Primary paper")}</Badge>
                <span className="text-xs text-muted-foreground">
                  {t.plural(itemCount, {
                    one: "{count} item",
                    other: "{count} items",
                  })}
                </span>
              </div>

              {slot && slot.papers.length > 0 ? (
                <>
                  <Select
                    value={mode === "create" ? "" : paperId}
                    onValueChange={(value) => {
                      setMode("paper");
                      setPaperId(value);
                    }}
                  >
                    <SelectTrigger className="h-10 rounded-xl px-3 text-sm">
                      <SelectValue placeholder={t("Destination")} />
                    </SelectTrigger>
                    <SelectContent>
                      {slot.papers.map((paper) => (
                        <SelectItem key={paper.id} value={paper.id}>
                          {paper.title} · {statusLabel(t, paper.status)} (
                          {paper.itemCount})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    size="sm"
                    variant={mode === "create" ? "brand" : "outline"}
                    className="self-start"
                    disabled={busy}
                    onClick={() => {
                      setMode("create");
                      setPaperId("");
                    }}
                  >
                    <FilePlus2 />
                    {t("Create paper")}
                  </Button>
                </>
              ) : (
                <div className="flex flex-col gap-2 rounded-xl bg-surface/70 p-3">
                  <p className="text-xs text-muted-foreground">
                    {t(
                      "No paper has been created for this exam yet. Create one now.",
                    )}
                  </p>
                  <Button
                    size="sm"
                    variant={mode === "create" ? "brand" : "outline"}
                    className="self-start"
                    onClick={() => setMode("create")}
                  >
                    <FilePlus2 />
                    {t("Create paper")}
                  </Button>
                </div>
              )}

              {mode === "create" ? (
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium">
                    {t("Set name (optional)")}
                  </span>
                  <Input
                    value={setName}
                    maxLength={40}
                    disabled={busy}
                    onChange={(event) => setSetName(event.target.value)}
                    placeholder={t("Set A")}
                  />
                </div>
              ) : null}
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-border/70 p-4">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-brand-700"
                checked={saveToBank}
                onChange={(event) => setSaveToBank(event.target.checked)}
                disabled={busy}
              />
              <span className="flex flex-col gap-0.5">
                <span className="text-sm font-medium">
                  {t("Also save to Primary sections")}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t(
                    "Untick to keep these sections only in the paper. Sections no paper uses are removed after 30 days.",
                  )}
                </span>
              </span>
            </label>

            {error ? (
              <p className="text-xs text-danger" role="alert">
                {error}
              </p>
            ) : null}
          </div>
        ) : step === "done" && result ? (
          <div className="flex flex-col gap-3">
            {result.paperId && result.added > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 p-4">
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <CheckCircle2 className="size-4 text-brand-700" />
                    {result.className} · {result.subjectName}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {result.title} · {t("{added} added", { added: result.added })}
                    {result.skipped > 0
                      ? ` · ${t("{count} already there", {
                          count: result.skipped,
                        })}`
                      : ""}
                  </span>
                </div>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/papers/${result.paperId}/edit`}>
                    {t("Open paper")}
                    <ArrowRight />
                  </Link>
                </Button>
              </div>
            ) : (
              <p className="py-2 text-sm text-muted-foreground">
                {t("No sections were added.")}
              </p>
            )}
            {result.savedToBank ? (
              <div className="rounded-xl bg-[#e8f2e2] px-3 py-2 text-xs text-[#1d4a00]">
                {t("These sections are also in your Primary sections.")}
              </div>
            ) : result.bankError ? (
              <div className="rounded-xl bg-[#fbf0dc] px-3 py-2 text-xs text-[#7a4a00]">
                {t.text(result.bankError)}
              </div>
            ) : (
              <div className="rounded-xl bg-surface/70 px-3 py-2 text-xs text-muted-foreground">
                {t(
                  "These sections stay out of Primary sections. Sections no paper uses are removed after 30 days.",
                )}
              </div>
            )}
          </div>
        ) : null}

        <DialogFooter className="gap-2">
          {step === "done" && result ? (
            <Button variant="brand" onClick={() => onDone(result)}>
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
                  disabled={
                    busy ||
                    itemCount === 0 ||
                    (mode === "paper" && !paperId) ||
                    (mode === "create" && !slot)
                  }
                >
                  {busy ? <Loader2 className="animate-spin" /> : <Plus />}
                  {t.plural(itemCount, {
                    one: "Add {count} item to a paper",
                    other: "Add {count} items to a paper",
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
  exams: ExamTarget[];
  onPick: (exam: ExamTarget) => void;
  t: Translate;
  locale: Locale;
}) {
  if (exams.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-center">
        <p className="text-sm text-muted-foreground">
          {t("No open exam includes this class and subject.")}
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
