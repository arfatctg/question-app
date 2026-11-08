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
import { emptyActionState, type ActionState } from "@/lib/form-state";
import {
  MAX_GENERATION_AMOUNT,
  MIN_GENERATION_AMOUNT,
  type GenerationType,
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
  pageCount: number;
  bookTitle: string;
};

export type GenerationQuotaSummary = {
  questions: { used: number; limit: number | null };
  runs: { used: number; limit: number | null };
  resetsOn: string;
};

export type GenerationRunSummary = {
  id: string;
  label: string;
  type: GenerationType;
  questions: number;
  status: "SUCCEEDED" | "FAILED" | "PROCESSING";
  when: string;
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

function labelFor(title: string, titleBn: string | null) {
  return titleBn && titleBn !== title ? `${titleBn} · ${title}` : title;
}

function quotaLine(quota: GenerationQuotaSummary) {
  const part = (state: { used: number; limit: number | null }, unit: string) => {
    if (state.limit === null) return `Unlimited ${unit}`;
    const left = Math.max(0, state.limit - state.used);
    return `${left} of ${state.limit} ${unit} left`;
  };
  return `${part(quota.runs, "runs")} · ${part(quota.questions, "questions")} · resets ${quota.resetsOn}`;
}

export function GeneratePanel({
  sourcesUrl,
  action,
  reviewBase,
  quota,
  recent,
}: {
  sourcesUrl: string;
  action: GenerateAction;
  reviewBase: string;
  quota: GenerationQuotaSummary | null;
  recent: GenerationRunSummary[];
}) {
  const [state, formAction, pending] = React.useActionState(
    action,
    emptyActionState,
  );

  const [classes, setClasses] = React.useState<SourceClass[]>([]);
  const [subjects, setSubjects] = React.useState<SourceSubject[]>([]);
  const [chapters, setChapters] = React.useState<SourceChapter[]>([]);
  const [classId, setClassId] = React.useState("");
  const [classSubjectId, setClassSubjectId] = React.useState("");
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [type, setType] = React.useState<GenerationType>("CQ");
  const [amount, setAmount] = React.useState("10");
  const [loadingCouncils, setLoadingCouncils] = React.useState(false);
  const [loadingChapters, setLoadingChapters] = React.useState(false);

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
      return;
    }
    let cancelled = false;
    setLoadingChapters(true);
    fetch(`${sourcesUrl}?classSubjectId=${encodeURIComponent(classSubjectId)}`)
      .then((response) => (response.ok ? response.json() : Promise.reject()))
      .then((data: { chapters?: SourceChapter[] }) => {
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
  }, [classSubjectId, sourcesUrl]);

  const enabled = chapters.filter((chapter) => chapter.pageCount > 0);
  const enabledIds = enabled.map((chapter) => chapter.id);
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
  const canGenerate =
    classSubjectId !== "" && selectedEnabled.length > 0 && amountValid;

  function changeClass(next: string) {
    setClassId(next);
    setSubjects([]);
    setClassSubjectId("");
    setChapters([]);
    setSelected(new Set());
  }

  function changeSubject(next: string) {
    setClassSubjectId(next);
    setChapters([]);
    setSelected(new Set());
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
    setSelected(allSelected ? new Set() : new Set(enabledIds));
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <Card>
        <CardHeader>
          <CardTitle>Generate from a textbook</CardTitle>
          <CardDescription>
            The AI reads the text you already extracted from the chosen
            chapters and writes new questions. Nothing outside that text is
            used.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={formAction} className="flex flex-col gap-5">
            {state.error ? (
              <p
                role="alert"
                className="rounded-2xl bg-[#fbe9e9] px-4 py-3 text-sm text-[#8a1f1f]"
              >
                {state.error}
              </p>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">
                  Class
                </span>
                <Select
                  value={classId}
                  onValueChange={changeClass}
                  disabled={pending}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select a class" />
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
                  Subject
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
                          ? "Pick a class first"
                          : loadingCouncils
                            ? "Loading subjects…"
                            : "Select a subject"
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
                  Chapters
                </span>
                {enabled.length > 0 ? (
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Checkbox
                      checked={allSelected}
                      indeterminate={partlySelected}
                      onCheckedChange={toggleAll}
                      disabled={pending}
                      aria-label="Select all chapters"
                    />
                    <button
                      type="button"
                      onClick={toggleAll}
                      disabled={pending}
                      className="hover:text-foreground"
                    >
                      {allSelected ? "Clear all" : "Select all"}
                    </button>
                  </span>
                ) : null}
              </div>

              <div className="max-h-80 overflow-y-auto rounded-2xl border border-border">
                {!classSubjectId ? (
                  <p className="px-4 py-6 text-sm text-muted-foreground">
                    Pick a class and subject to see its chapters.
                  </p>
                ) : loadingChapters ? (
                  <p className="px-4 py-6 text-sm text-muted-foreground">
                    Loading chapters…
                  </p>
                ) : chapters.length === 0 ? (
                  <p className="px-4 py-6 text-sm text-muted-foreground">
                    This subject has no published book chapters yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {chapters.map((chapter) => {
                      const available = chapter.pageCount > 0;
                      return (
                        <li
                          key={chapter.id}
                          className={cn(
                            "flex items-start gap-3 px-4 py-3 transition",
                            available ? "hover:bg-surface" : "opacity-60",
                          )}
                        >
                          <Checkbox
                            checked={selected.has(chapter.id)}
                            disabled={!available || pending}
                            onCheckedChange={() => toggle(chapter.id)}
                            aria-label={labelFor(chapter.title, chapter.titleBn)}
                            className="mt-0.5"
                          />
                          <button
                            type="button"
                            onClick={() => toggle(chapter.id)}
                            disabled={!available || pending}
                            className="flex min-w-0 flex-1 flex-col items-start text-left disabled:cursor-not-allowed"
                          >
                            <span className="text-sm font-medium">
                              {labelFor(chapter.title, chapter.titleBn)}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {chapter.bookTitle} ·{" "}
                              {available
                                ? `${chapter.pageCount} page${chapter.pageCount === 1 ? "" : "s"}`
                                : "No text yet"}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
              {selectedEnabled.length > 0 ? (
                <p className="text-xs text-muted-foreground">
                  {selectedEnabled.length} chapter
                  {selectedEnabled.length === 1 ? "" : "s"} selected
                </p>
              ) : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">
                  Question type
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
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">
                  How many questions
                </span>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={MIN_GENERATION_AMOUNT}
                    max={MAX_GENERATION_AMOUNT}
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    disabled={pending}
                    aria-label="How many questions"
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
              </div>
            </div>

            <input type="hidden" name="classSubjectId" value={classSubjectId} />
            <input type="hidden" name="type" value={type} />
            <input type="hidden" name="amount" value={amount} />
            {selectedEnabled.map((id) => (
              <input key={id} type="hidden" name="chapterIds" value={id} />
            ))}

            {quota ? (
              <p className="text-xs text-muted-foreground">{quotaLine(quota)}</p>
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
                ? "Reading the chapters and writing questions…"
                : `Generate ${amountValid ? amountNumber : ""} ${type} question${amountNumber === 1 ? "" : "s"}`}
            </Button>

            {pending ? (
              <p className="text-center text-xs text-muted-foreground">
                A long run can take a minute. Keep this page open.
              </p>
            ) : null}
          </form>
        </CardContent>
      </Card>

      <Card className="h-fit">
        <CardHeader>
          <CardTitle>Recent runs</CardTitle>
          <CardDescription>
            Every run is kept so you can review or re-read its questions.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {recent.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No generations yet.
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
                        {STATUS_LABEL[run.status]}
                      </Badge>
                      <span>
                        {run.type} · {run.questions || "—"}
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
