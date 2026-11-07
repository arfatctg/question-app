"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  FileImage,
  Images,
  LoaderCircle,
  Square,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

const MAX_BYTES = 15 * 1024 * 1024;
const ACCEPTED = ["image/png", "image/jpeg", "image/webp"];

type Readiness = { ok: true; model: string } | { ok: false; error: string };

type RowStatus = "queued" | "uploading" | "done" | "empty" | "error";

type Row = {
  key: string;
  file: File;
  status: RowStatus;
  blocks?: number;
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
  defaultFirstPage: number | null;
  /** Pages that already carry text, so a re-upload is visible before it runs. */
  existingPages: number[];
  readiness: Readiness;
};

function sizeLabel(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ChapterImageUpload({
  chapterId,
  defaultFirstPage,
  existingPages,
  readiness,
}: Props) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [firstPage, setFirstPage] = useState(
    defaultFirstPage ? String(defaultFirstPage) : "",
  );
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [totals, setTotals] = useState({ images: 0, blocks: 0, tokens: 0 });

  const start = Number.parseInt(firstPage, 10);
  const first = Number.isInteger(start) && start > 0 ? start : null;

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
      if (!ACCEPTED.includes(file.type)) rejected.push(`${file.name} is not a PNG, JPEG or WebP.`);
      else if (file.size > MAX_BYTES) rejected.push(`${file.name} is larger than 15 MB.`);
      else
        accepted.push({
          key: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          status: "queued",
        });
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
    setTotals({ images: 0, blocks: 0, tokens: 0 });

    const queue = rows.filter((row) => row.status !== "done");
    let images = 0;
    let blocks = 0;
    let tokens = 0;

    for (const row of queue) {
      if (cancelled.current) break;
      const index = rows.findIndex((item) => item.key === row.key);
      const page = pageOf(index);
      patch(row.key, { status: "uploading", note: undefined, blocks: undefined });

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
            note: data?.error ?? "That image could not be extracted.",
          });
          if (response.status === 429) break;
          continue;
        }

        images += 1;
        const added = data?.added ?? 0;
        blocks += added;
        tokens += data?.tokensUsed ?? 0;
        patch(row.key, {
          status: added > 0 ? "done" : "empty",
          blocks: added,
          tokens: data?.tokensUsed ?? null,
          note: added > 0 ? undefined : (data?.reason ?? "No readable text on this page."),
        });
        setTotals({ images, blocks, tokens });
        router.refresh();
      } catch {
        patch(row.key, {
          status: "error",
          note: "The connection dropped. Try this image again.",
        });
      }
    }

    setTotals({ images, blocks, tokens });
    setRunning(false);
  }

  function stop() {
    cancelled.current = true;
  }

  const pending = rows.filter((row) => row.status === "queued" || row.status === "error");
  const ready = readiness.ok;

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-medium">
            <Images className="size-5" />
            Add pages from images
          </h2>
          <p className="text-sm text-muted-foreground">
            Export the chapter’s PDF pages as PNG or JPEG, then upload them here in
            order. Each image is read and its text is added to the end of this
            chapter. Only the text is stored, never the image.
          </p>
        </div>
        {rows.length > 0 ? <Badge variant="muted">{rows.length} images</Badge> : null}
      </div>

      {ready ? (
        <p className="rounded-2xl bg-surface px-4 py-3 text-sm">
          <span className="font-medium">{readiness.model}</span> reads each page image
          and rebuilds its headings, bold text and body text.
        </p>
      ) : (
        <p className="flex items-start gap-2 rounded-2xl bg-[#fbf0dc] px-4 py-3 text-sm text-[#7a4a00]">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <span>No AI provider is configured yet: {readiness.error}</span>
        </p>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <input
          ref={input}
          type="file"
          accept={ACCEPTED.join(",")}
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
          onClick={() => input.current?.click()}
          disabled={running}
        >
          <FileImage />
          {rows.length === 0 ? "Choose page images" : "Add more images"}
        </Button>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          First image is page
          <Input
            value={firstPage}
            onChange={(event) => setFirstPage(event.target.value)}
            inputMode="numeric"
            placeholder="optional"
            className="h-10 w-32"
            disabled={running}
          />
        </label>
        <p className="pb-2 text-xs text-muted-foreground">
          {first === null
            ? "Leave the page number empty to save the text without one."
            : `Pages ${first}–${first + Math.max(0, rows.length - 1)} will be recorded.`}
        </p>
      </div>

      {error ? (
        <p className="flex items-start gap-2 rounded-2xl bg-[#fbe9e9] px-4 py-3 text-sm text-[#8a1f1f]">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}

      {rows.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {rows.map((row, index) => {
            const page = pageOf(index);
            const already = page !== null && existingPages.includes(page);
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
                  <Badge variant={already ? "warning" : "outline"}>
                    page {page}
                    {already ? " · has text" : ""}
                  </Badge>
                ) : null}

                {row.status === "uploading" ? (
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <LoaderCircle className="size-3.5 animate-spin" />
                    Reading…
                  </span>
                ) : null}
                {row.status === "done" ? (
                  <span className="flex items-center gap-1.5 text-xs text-[#256b3a]">
                    <CheckCircle2 className="size-3.5" />
                    {row.blocks} blocks
                    {row.tokens ? ` · ${row.tokens.toLocaleString()} tokens` : ""}
                  </span>
                ) : null}
                {row.status === "empty" ? (
                  <span className="text-xs text-muted-foreground">{row.note}</span>
                ) : null}
                {row.status === "error" ? (
                  <span className="flex items-center gap-1.5 text-xs text-[#8a1f1f]">
                    <TriangleAlert className="size-3.5" />
                    {row.note}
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
                  <span className="sr-only">Remove {row.file.name}</span>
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
            ? `Reading page ${totals.images + 1} of ${pending.length}`
            : pending.length > 0
              ? `Extract ${pending.length} page${pending.length === 1 ? "" : "s"}`
              : "Extract pages"}
        </Button>
        {running ? (
          <Button type="button" variant="outline" onClick={stop}>
            <Square />
            Stop after this page
          </Button>
        ) : null}
        {totals.images > 0 ? (
          <p className="text-sm text-muted-foreground">
            {totals.images} page{totals.images === 1 ? "" : "s"} read ·{" "}
            {totals.blocks} blocks added
            {totals.tokens > 0 ? ` · ${totals.tokens.toLocaleString()} tokens` : ""}
          </p>
        ) : null}
      </div>

      <p className="text-xs text-muted-foreground">
        Text is appended as each image finishes, so the blocks follow the order you
        uploaded. Edit, move or delete any block below once the run ends.
      </p>
    </Card>
  );
}
