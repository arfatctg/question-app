"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  FileImage,
  FileText,
  Images,
  LoaderCircle,
  Square,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { ExtractionProgress, type ProgressState } from "@/components/master/books/extraction-progress";
import { BookUploadPanel } from "@/components/master/books/upload-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n/translate";
import { cn } from "@/lib/utils";

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_PDF_BYTES = 120 * 1024 * 1024;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

const SCOPES = [
  { value: "chapter", label: "This chapter" },
  { value: "book", label: "Whole book" },
] as const satisfies ReadonlyArray<{
  value: "chapter" | "book";
  label: MessageKey;
}>;

type Readiness =
  | { ok: true; model: string; capability: "image" | "none" }
  | { ok: false; error: string };

type RowStatus = "queued" | "uploading" | "done" | "empty" | "error";

type Row = {
  key: string;
  file: File;
  status: RowStatus;
  pages?: number;
  tokens?: number | null;
  note?: string;
};

type PageResponse = {
  error?: string;
  added?: number;
  pageNumber?: number | null;
  tokensUsed?: number | null;
  reason?: string;
};

type Props = {
  chapterId: string;
  chapterTitle: string;
  chapterPageCount: number;
  defaultFirstPage: number | null;
  book: {
    id: string;
    hasSource: boolean;
    pageCount: number | null;
    pageTotal: number;
  };
  readiness: Readiness;
  runningJob: ProgressState | null;
};

function sizeLabel(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function prelimState(jobId: string): ProgressState {
  return {
    ok: true,
    jobId,
    status: "QUEUED",
    phase: "content",
    chunksDone: 0,
    chunksTotal: 0,
    tokensUsed: 0,
    error: null,
    warnings: [],
  };
}

export function PageImportPanel({
  chapterId,
  chapterTitle,
  chapterPageCount,
  defaultFirstPage,
  book,
  readiness,
  runningJob,
}: Props) {
  const t = useT();
  const router = useRouter();
  const [scope, setScope] = useState<"chapter" | "book">("chapter");

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium">{t("Import pages")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("Read a chapter’s page images or a chapter PDF into pages of this chapter, or upload the whole book and let the extraction split it into chapters.")}
          </p>
        </div>
        <div className="flex rounded-full bg-surface p-1">
          {SCOPES.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              onClick={() => setScope(value)}
              className={cn(
                "rounded-full px-3 py-1.5 text-sm transition",
                scope === value
                  ? "bg-white font-medium text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(label)}
            </button>
          ))}
        </div>
      </div>

      {scope === "book" ? (
        <BookUploadPanel
          bookId={book.id}
          hasSource={book.hasSource}
          pageCount={book.pageCount}
          blockCount={book.pageTotal}
          readiness={readiness}
        />
      ) : (
        <ChapterImport
          chapterId={chapterId}
          chapterTitle={chapterTitle}
          chapterPageCount={chapterPageCount}
          defaultFirstPage={defaultFirstPage}
          readiness={readiness}
          runningJob={runningJob}
          onChanged={() => router.refresh()}
        />
      )}
    </Card>
  );
}

function ChapterImport({
  chapterId,
  chapterTitle,
  chapterPageCount,
  defaultFirstPage,
  readiness,
  runningJob,
  onChanged,
}: {
  chapterId: string;
  chapterTitle: string;
  chapterPageCount: number;
  defaultFirstPage: number | null;
  readiness: Readiness;
  runningJob: ProgressState | null;
  onChanged: () => void;
}) {
  const t = useT();
  const imageInput = useRef<HTMLInputElement>(null);
  const pdfInput = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [firstPage, setFirstPage] = useState(
    defaultFirstPage ? String(defaultFirstPage) : "",
  );
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [totals, setTotals] = useState({ pages: 0, tokens: 0 });

  const [pdf, setPdf] = useState<File | null>(null);
  const [starting, setStarting] = useState(false);
  const [jobId, setJobId] = useState<string | null>(runningJob?.jobId ?? null);

  const start = Number.parseInt(firstPage, 10);
  const first = Number.isInteger(start) && start > 0 ? start : null;
  const ready = readiness.ok;
  const pdfReady = readiness.ok && readiness.capability === "image";

  function pageOf(index: number) {
    return first === null ? null : first + index;
  }

  function patch(key: string, next: Partial<Row>) {
    setRows((current) =>
      current.map((row) => (row.key === key ? { ...row, ...next } : row)),
    );
  }

  function addFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError(null);

    const accepted: Row[] = [];
    const rejected: string[] = [];
    for (const file of Array.from(files)) {
      if (!IMAGE_TYPES.includes(file.type)) {
        rejected.push(
          t("{name} is not a PNG, JPEG or WebP.", { name: file.name }),
        );
      } else if (file.size > MAX_IMAGE_BYTES) {
        rejected.push(t("{name} is larger than 15 MB.", { name: file.name }));
      } else {
        accepted.push({
          key: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          status: "queued",
        });
      }
    }

    if (rejected.length > 0) setError(rejected.join(" "));
    setRows((current) => [...current, ...accepted]);
  }

  function remove(key: string) {
    setRows((current) => current.filter((row) => row.key !== key));
  }

  async function run() {
    if (running) return;
    setRunning(true);
    cancelled.current = false;
    setError(null);
    setTotals({ pages: 0, tokens: 0 });

    const queue = rows.filter((row) => row.status !== "done");
    let pages = 0;
    let tokens = 0;

    for (const row of queue) {
      if (cancelled.current) break;
      const index = rows.findIndex((item) => item.key === row.key);
      const page = pageOf(index);
      patch(row.key, { status: "uploading", note: undefined, pages: undefined });

      try {
        const response = await fetch(
          `/api/master/books/chapters/${chapterId}/images${page === null ? "" : `?page=${page}`}`,
          {
            method: "POST",
            headers: { "Content-Type": row.file.type },
            body: row.file,
          },
        );
        const data = (await response.json().catch(() => null)) as PageResponse | null;

        if (!response.ok) {
          patch(row.key, {
            status: "error",
            note: t.text(data?.error ?? t("That image could not be read.")),
          });
          if (response.status === 429) break;
          continue;
        }

        const added = data?.added ?? 0;
        pages += added;
        tokens += data?.tokensUsed ?? 0;
        patch(row.key, {
          status: added > 0 ? "done" : "empty",
          pages: added,
          tokens: data?.tokensUsed ?? null,
          note:
            added > 0
              ? undefined
              : t.text(data?.reason ?? t("No readable text on this page.")),
        });
        setTotals({ pages, tokens });
        onChanged();
      } catch {
        patch(row.key, {
          status: "error",
          note: t("The connection dropped. Try this image again."),
        });
      }
    }

    setTotals({ pages, tokens });
    setRunning(false);
  }

  function stop() {
    cancelled.current = true;
  }

  async function startPdf() {
    if (!pdf) {
      setError(t("Choose the chapter PDF first."));
      return;
    }
    if (pdf.size > MAX_PDF_BYTES) {
      setError(t("That file is larger than 120 MB. Split the chapter and try again."));
      return;
    }
    if (
      chapterPageCount === 0 &&
      window.confirm(
        t("This PDF is read page by page. Start the extraction of “{title}” now?", {
          title: chapterTitle,
        }),
      ) === false
    ) {
      return;
    }
    setError(null);
    setStarting(true);
    try {
      const response = await fetch(
        `/api/master/books/chapters/${chapterId}/extract`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/pdf",
            Accept: "application/json",
          },
          body: pdf,
        },
      );
      const data = (await response.json().catch(() => null)) as {
        error?: string;
        jobId?: string;
      } | null;
      if (!response.ok || !data?.jobId) {
        setError(t.text(data?.error ?? t("The extraction could not be started.")));
        return;
      }
      setPdf(null);
      setJobId(data.jobId);
      onChanged();
    } catch {
      setError(t("The connection dropped while starting the extraction."));
    } finally {
      setStarting(false);
    }
  }

  const pending = rows.filter((row) => row.status === "queued" || row.status === "error");

  return (
    <div className="flex flex-col gap-4">
      {ready ? (
        <p className="rounded-2xl bg-surface px-4 py-3 text-sm">
          <span className="font-medium">{readiness.model}</span>{" "}
          {t("reads each page image and rebuilds the page’s text, keeping its headings, lists, tables and pictures in place.")}
        </p>
      ) : (
        <p className="flex items-start gap-2 rounded-2xl bg-[#fbf0dc] px-4 py-3 text-sm text-[#7a4a00]">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <span>
            {t("No AI provider is configured yet: {error}", {
              error: t.text(readiness.error),
            })}
          </span>
        </p>
      )}

      {error ? (
        <p className="flex items-start gap-2 rounded-2xl bg-[#fbe9e9] px-4 py-3 text-sm text-[#8a1f1f]">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <span>{t.text(error)}</span>
        </p>
      ) : null}

      {jobId ? (
        <ExtractionProgress
          jobId={jobId}
          initial={runningJob?.jobId === jobId ? runningJob : prelimState(jobId)}
        />
      ) : null}

      <div className="flex flex-col gap-3 rounded-2xl border border-border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-medium">
            <Images className="size-4" />
            {t("From page images")}
          </h3>
          {rows.length > 0 ? (
            <Badge variant="muted">
              {t.plural(rows.length, {
                one: "{count} image",
                other: "{count} images",
              })}
            </Badge>
          ) : null}
        </div>
        <p className="text-sm text-muted-foreground">
          {t("Export the chapter’s pages as PNG, JPEG or WebP and upload them in order. Each image becomes one page of this chapter.")}
        </p>

        <div className="flex flex-wrap items-end gap-3">
          <input
            ref={imageInput}
            type="file"
            accept={IMAGE_TYPES.join(",")}
            multiple
            className="sr-only"
            onChange={(event) => {
              addFiles(event.target.files);
              event.target.value = "";
            }}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => imageInput.current?.click()}
            disabled={running}
          >
            <FileImage />
            {rows.length === 0 ? t("Choose page images") : t("Add more images")}
          </Button>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("First image is page")}
            <Input
              value={firstPage}
              onChange={(event) => setFirstPage(event.target.value)}
              inputMode="numeric"
              placeholder={t("optional")}
              className="h-10 w-32"
              disabled={running}
            />
          </label>
          <p className="pb-2 text-xs text-muted-foreground">
            {first === null
              ? t("Leave the page number empty to store the pages without a printed number.")
              : t("Pages {start}–{end} will be recorded.", {
                  start: first,
                  end: first + Math.max(0, rows.length - 1),
                })}
          </p>
        </div>

        {rows.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {rows.map((row, index) => {
              const page = pageOf(index);
              return (
                <li
                  key={row.key}
                  className="flex flex-wrap items-center gap-2 rounded-2xl bg-surface px-4 py-2.5 text-sm"
                >
                  <span className="min-w-0 flex-1 truncate">{row.file.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {sizeLabel(row.file.size)}
                  </span>
                  {page !== null ? (
                    <Badge variant="outline">
                      {t("page {number}", { number: page })}
                    </Badge>
                  ) : null}

                  {row.status === "uploading" ? (
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <LoaderCircle className="size-3.5 animate-spin" />
                      {t("Reading…")}
                    </span>
                  ) : null}
                  {row.status === "done" ? (
                    <span className="flex items-center gap-1.5 text-xs text-[#256b3a]">
                      <CheckCircle2 className="size-3.5" />
                      {t("page added")}
                      {row.tokens
                        ? ` · ${t("{count} tokens", {
                            count: row.tokens.toLocaleString(),
                          })}`
                        : ""}
                    </span>
                  ) : null}
                  {row.status === "empty" ? (
                    <span className="text-xs text-muted-foreground">
                      {t.text(row.note)}
                    </span>
                  ) : null}
                  {row.status === "error" ? (
                    <span className="flex items-center gap-1.5 text-xs text-[#8a1f1f]">
                      <TriangleAlert className="size-3.5" />
                      {t.text(row.note)}
                    </span>
                  ) : null}

                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => remove(row.key)}
                    disabled={running}
                  >
                    <Trash2 />
                    <span className="sr-only">
                      {t("Remove {name}", { name: row.file.name })}
                    </span>
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            onClick={run}
            disabled={!ready || running || pending.length === 0}
          >
            {running ? <LoaderCircle className="animate-spin" /> : <Images />}
            {running
              ? t("Reading page {page} of {total}", {
                  page: totals.pages + 1,
                  total: pending.length,
                })
              : pending.length > 0
                ? t.plural(pending.length, {
                    one: "Extract {count} page",
                    other: "Extract {count} pages",
                  })
                : t("Extract pages")}
          </Button>
          {running ? (
            <Button type="button" variant="outline" onClick={stop}>
              <Square />
              {t("Stop after this page")}
            </Button>
          ) : null}
          {totals.pages > 0 ? (
            <p className="text-sm text-muted-foreground">
              {t.plural(totals.pages, {
                one: "{count} page added",
                other: "{count} pages added",
              })}
              {totals.tokens > 0
                ? ` · ${t("{count} tokens", {
                    count: totals.tokens.toLocaleString(),
                  })}`
                : ""}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-2xl border border-border p-4">
        <h3 className="flex items-center gap-2 font-medium">
          <FileText className="size-4" />
          {t("From a chapter PDF")}
        </h3>
        <p className="text-sm text-muted-foreground">
          {t("Upload a PDF that holds only this chapter. Its pages are rendered to images, read, and added to “{title}”. The PDF is deleted when it finishes.", { title: chapterTitle })}
        </p>

        {readiness.ok && !pdfReady ? (
          <p className="flex items-start gap-2 rounded-2xl bg-[#fbf0dc] px-4 py-3 text-sm text-[#7a4a00]">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span>
              <span className="font-medium">{readiness.model}</span>{" "}
              {t("cannot read image input. Use page images, or choose an image-capable model in Settings.")}
            </span>
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={pdfInput}
            type="file"
            accept="application/pdf,.pdf"
            className="sr-only"
            onChange={(event) => {
              setPdf(event.target.files?.[0] ?? null);
              setError(null);
            }}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => pdfInput.current?.click()}
            disabled={starting}
          >
            <FileText />
            {pdf ? t("Choose a different PDF") : t("Choose PDF")}
          </Button>
          {pdf ? (
            <span className="text-sm text-muted-foreground">
              {pdf.name} · {sizeLabel(pdf.size)}
            </span>
          ) : null}
          <Button
            type="button"
            variant="brand"
            onClick={startPdf}
            disabled={!pdfReady || starting || !pdf}
          >
            {starting ? <LoaderCircle className="animate-spin" /> : <FileText />}
            {starting ? t("Starting…") : t("Extract chapter")}
          </Button>
        </div>

        {chapterPageCount > 0 ? (
          <p className="text-xs text-muted-foreground">
            {t.plural(chapterPageCount, {
              one: "This chapter already holds {count} page, so a chapter PDF cannot be started until those pages are deleted.",
              other:
                "This chapter already holds {count} pages, so a chapter PDF cannot be started until those pages are deleted.",
            })}
          </p>
        ) : null}
      </div>
    </div>
  );
}
