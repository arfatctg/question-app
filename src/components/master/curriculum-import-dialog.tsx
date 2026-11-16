"use client";

import * as React from "react";
import {
  AlertCircle,
  FileJson,
  Image as ImageIcon,
  Loader2,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { emptyActionState } from "@/lib/form-state";
import { bulkCreateChapters } from "@/lib/master-actions";
import {
  chapterKey,
  coerceChapterImport,
  parseChapterImport,
  type ImportedChapter,
} from "@/lib/taxonomy-import";
import { cn } from "@/lib/utils";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const SAMPLE = `{
  "chapters": [
    {
      "title": "Chapter 1: Our Environment",
      "titleBn": "প্রথম অধ্যায়: আমাদের পরিবেশ",
      "lessons": ["The environment", "Living things"]
    },
    { "title": "Chapter 2: Plants", "lessons": [] }
  ]
}`;

type Tab = "json" | "image";

export function CurriculumImportDialog({
  classSubjectId,
  className,
  subjectName,
  existingTitles,
}: {
  classSubjectId: string;
  className: string;
  subjectName: string;
  existingTitles: string[];
}) {
  const [open, setOpen] = React.useState(false);
  const [instance, setInstance] = React.useState(0);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setInstance((value) => value + 1);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <Plus />
          Import chapters
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            Import chapters into {className} {subjectName}
          </DialogTitle>
          <DialogDescription>
            Paste a JSON list or read a photo of the contents page, then check
            the list before it is saved.
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <ImportForm
            key={instance}
            classSubjectId={classSubjectId}
            existingTitles={existingTitles}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ImportForm({
  classSubjectId,
  existingTitles,
  onClose,
}: {
  classSubjectId: string;
  existingTitles: string[];
  onClose: () => void;
}) {
  const [state, formAction, pending] = React.useActionState(
    bulkCreateChapters,
    emptyActionState,
  );
  const [tab, setTab] = React.useState<Tab>("json");
  const [json, setJson] = React.useState("");
  const [rows, setRows] = React.useState<ImportedChapter[] | null>(null);
  const [excluded, setExcluded] = React.useState<Set<string>>(new Set());
  const [file, setFile] = React.useState<File | null>(null);
  const [reading, setReading] = React.useState(false);
  const [readError, setReadError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (state.success) {
      toast.success(state.success);
      onClose();
    } else if (state.error) {
      toast.error(state.error);
    }
  }, [state, onClose]);

  const existing = React.useMemo(
    () => new Set(existingTitles.map((title) => chapterKey(title))),
    [existingTitles],
  );

  const parsed = React.useMemo(() => {
    if (tab === "image") {
      return rows ? { ok: true as const, chapters: rows } : null;
    }
    return json.trim() ? parseChapterImport(json) : null;
  }, [tab, json, rows]);

  const chapters =
    parsed?.ok === true
      ? parsed.chapters.filter(
          (chapter) => !excluded.has(chapterKey(chapter.title)),
        )
      : [];
  const parseError = parsed && !parsed.ok ? parsed.error : null;
  const lessonCount = chapters.reduce(
    (total, chapter) => total + chapter.lessons.length,
    0,
  );
  const duplicateCount = chapters.filter((chapter) =>
    existing.has(chapterKey(chapter.title)),
  ).length;

  async function loadJsonFile(event: React.ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (!chosen) return;
    try {
      setJson(await chosen.text());
      setExcluded(new Set());
    } catch {
      toast.error("Could not read that file.");
    }
  }

  async function readImage() {
    if (!file) {
      toast.error("Choose a photo of the contents page first.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error("The image must be 10 MB or smaller.");
      return;
    }

    setReading(true);
    setReadError(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch("/api/master/taxonomy/chapters/read", {
        method: "POST",
        body,
      });
      const data = (await response.json().catch(() => null)) as {
        chapters?: unknown;
        error?: string;
      } | null;
      if (!response.ok) {
        throw new Error(data?.error ?? "Could not read the image. Try again.");
      }
      if (!Array.isArray(data?.chapters)) {
        throw new Error("The AI reply did not contain a chapter list. Try again.");
      }

      const result = coerceChapterImport(data.chapters);
      if (!result.ok) throw new Error(result.error);

      setRows(result.chapters);
      setExcluded(new Set());
      toast.success(
        `Read ${result.chapters.length} chapter${result.chapters.length === 1 ? "" : "s"}. Check them before adding.`,
      );
    } catch (error) {
      setReadError(
        error instanceof Error ? error.message : "Could not read the image.",
      );
    } finally {
      setReading(false);
    }
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="classSubjectId" value={classSubjectId} />
      <input type="hidden" name="chapters" value={JSON.stringify(chapters)} />

      {state.error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          {state.error}
        </p>
      ) : null}

      <div className="inline-flex w-fit rounded-full bg-surface p-1">
        {(
          [
            { key: "json", label: "Paste JSON", icon: FileJson },
            { key: "image", label: "From a photo", icon: ImageIcon },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            aria-pressed={tab === item.key}
            className={cn(
              "flex items-center gap-2 rounded-full px-4 py-1.5 text-sm transition",
              tab === item.key
                ? "bg-white font-medium text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <item.icon className="size-4" />
            {item.label}
          </button>
        ))}
      </div>

      {tab === "json" ? (
        <div className="flex flex-col gap-2">
          <Textarea
            value={json}
            onChange={(event) => {
              setJson(event.target.value);
              setExcluded(new Set());
            }}
            placeholder={SAMPLE}
            spellCheck={false}
            className="min-h-40 font-mono text-xs"
            aria-label="Chapter list as JSON"
          />
          <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
            <FileJson className="size-4" />
            Load a .json file
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={loadJsonFile}
            />
          </label>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-3xl border border-dashed border-border bg-surface px-4 py-8 text-center text-sm text-muted-foreground transition hover:border-brand-500 hover:text-foreground">
            <ImageIcon className="size-6" />
            {file ? file.name : "Choose a photo of the contents page"}
            <span className="text-xs">
              PNG, JPEG or WebP · up to 10 MB
            </span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setReadError(null);
              }}
            />
          </label>
          <Button
            type="button"
            variant="outline"
            onClick={readImage}
            disabled={reading || !file}
            className="w-fit"
          >
            {reading ? <Loader2 className="animate-spin" /> : <Sparkles />}
            {reading ? "Reading the page…" : "Read with AI"}
          </Button>
          {readError ? (
            <p role="alert" className="text-sm text-destructive">
              {readError}
            </p>
          ) : null}
          {rows && rows.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              The AI read {rows.length} chapter{rows.length === 1 ? "" : "s"}.
              Remove anything it got wrong before adding.
            </p>
          ) : null}
        </div>
      )}

      {parseError ? (
        <p role="alert" className="text-sm text-destructive">
          {parseError}
        </p>
      ) : null}

      {chapters.length > 0 ? (
        <div className="flex flex-col gap-1 rounded-3xl bg-surface px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Review
            </p>
            <p className="text-xs text-muted-foreground tabular-nums">
              {chapters.length} chapter{chapters.length === 1 ? "" : "s"} ·{" "}
              {lessonCount} lesson{lessonCount === 1 ? "" : "s"}
              {duplicateCount > 0
                ? ` · ${duplicateCount} already here, will be skipped`
                : ""}
            </p>
          </div>
          <ul className="flex max-h-64 flex-col divide-y divide-border/60 overflow-y-auto">
            {chapters.map((chapter) => (
              <li
                key={chapterKey(chapter.title)}
                className="flex items-start justify-between gap-2 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm">{chapter.title}</p>
                  {chapter.titleBn ? (
                    <p className="truncate font-bengali text-xs text-muted-foreground">
                      {chapter.titleBn}
                    </p>
                  ) : null}
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {chapter.lessons.length} lesson
                    {chapter.lessons.length === 1 ? "" : "s"}
                    {existing.has(chapterKey(chapter.title))
                      ? " · already exists"
                      : ""}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setExcluded((current) => {
                      const next = new Set(current);
                      next.add(chapterKey(chapter.title));
                      return next;
                    })
                  }
                  aria-label={`Remove ${chapter.title}`}
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <DialogFooter>
        <Button
          type="submit"
          disabled={pending || chapters.length === 0}
        >
          {pending ? <Loader2 className="animate-spin" /> : null}
          {pending
            ? "Adding…"
            : chapters.length > 0
              ? `Add ${chapters.length} chapter${chapters.length === 1 ? "" : "s"}`
              : "Add chapters"}
        </Button>
      </DialogFooter>
    </form>
  );
}
