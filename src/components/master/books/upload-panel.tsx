"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp, LoaderCircle, ScanLine, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useT } from "@/i18n/client";

const MAX_BYTES = 120 * 1024 * 1024;
const LARGE_JOB_PAGES = 150;

type Readiness =
  | { ok: true; model: string; capability: "image" | "none" }
  | { ok: false; error: string };

type UploadPanelProps = {
  bookId: string;
  hasSource: boolean;
  pageCount: number | null;
  blockCount: number;
  readiness: Readiness;
};

type UploadResponse = { error?: string; pageCount?: number };

function putPdf(url: string, file: File, onProgress: (percent: number) => void) {
  return new Promise<
    { ok: boolean; status: number; data: UploadResponse | null }
  >((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", "application/pdf");
    xhr.setRequestHeader("Accept", "application/json");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => {
      let data: UploadResponse | null = null;
      try {
        data = JSON.parse(xhr.responseText) as UploadResponse;
      } catch {
        data = null;
      }
      resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, data });
    };
    xhr.onerror = () => reject(new Error("network"));
    xhr.send(file);
  });
}

export function BookUploadPanel({
  bookId,
  hasSource,
  pageCount,
  blockCount,
  readiness,
}: UploadPanelProps) {
  const t = useT();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploadedPages, setUploadedPages] = useState<number | null>(null);

  const pages = uploadedPages ?? pageCount;
  const sourced = hasSource || uploadedPages !== null;
  const ready = readiness.ok && readiness.capability === "image";
  const canUpload = blockCount === 0;

  async function upload() {
    if (!file) {
      setError(t("Choose the textbook PDF first."));
      return;
    }
    if (file.size > MAX_BYTES) {
      setError(t("That file is larger than 120 MB. Split it and upload a smaller PDF."));
      return;
    }
    setError(null);
    setUploading(true);
    setProgress(0);
    try {
      const result = await putPdf(
        `/api/master/books/${bookId}/source`,
        file,
        setProgress,
      );
      if (!result.ok) {
        setError(
          result.status === 413
            ? t("The server rejected this file as too large. Split the PDF and upload a smaller one.")
            : t.text(result.data?.error ?? t("The upload failed. Try again.")),
        );
        return;
      }
      setUploadedPages(result.data?.pageCount ?? null);
      setFile(null);
      router.refresh();
    } catch {
      setError(t("The connection dropped during the upload. Try again."));
    } finally {
      setUploading(false);
    }
  }

  async function start() {
    if (pages && pages > LARGE_JOB_PAGES) {
      const ok = window.confirm(
        t(
          "This book has {count} pages, so extraction will take a while and use a lot of tokens. Start it now?",
          { count: pages },
        ),
      );
      if (!ok) return;
    }
    setError(null);
    setStarting(true);
    try {
      const response = await fetch(`/api/master/books/${bookId}/extract`, {
        method: "POST",
        headers: { Accept: "application/json" },
      });
      const data = (await response.json().catch(() => null)) as {
        error?: string;
        jobId?: string;
      } | null;
      if (!response.ok || !data?.jobId) {
        setError(t.text(data?.error ?? t("The extraction could not be started.")));
        setStarting(false);
        return;
      }
      router.push(`/master/books/extractions/${data.jobId}`);
    } catch {
      setError(t("The connection dropped while starting the extraction."));
      setStarting(false);
    }
  }

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium">{t("Source PDF")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("The PDF is deleted from the server once extraction finishes. Institutions only ever read the extracted text.")}
          </p>
        </div>
        {sourced ? (
          <Badge variant="success">
            {pages ? t("{count} pages", { count: pages }) : t("Uploaded")}
          </Badge>
        ) : blockCount > 0 ? (
          <Badge variant="muted">{t("Deleted after extraction")}</Badge>
        ) : (
          <Badge variant="muted">{t("Not uploaded")}</Badge>
        )}
      </div>

      {readiness.ok ? (
        readiness.capability === "image" ? (
          <p className="rounded-2xl bg-surface px-4 py-3 text-sm">
            <span className="font-medium">{readiness.model}</span>{" "}
            {t("reads page images, so each page is rendered to an image before it is sent. Cover pages, headings and bold text are handled without OCR.")}
          </p>
        ) : (
          <p className="flex items-start gap-2 rounded-2xl bg-[#fbf0dc] px-4 py-3 text-sm text-[#7a4a00]">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span>
              <span className="font-medium">{readiness.model}</span>{" "}
              {t("cannot read image input, so extraction is blocked. Choose an image-capable model in Settings.")}
            </span>
          </p>
        )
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

      {canUpload ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={input}
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setError(null);
              }}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => input.current?.click()}
              disabled={uploading}
            >
              <FileUp />
              {file
                ? t("Choose a different PDF")
                : sourced
                  ? t("Replace PDF")
                  : t("Choose PDF")}
            </Button>
            {file ? (
              <span className="text-sm text-muted-foreground">
                {file.name} · {(file.size / (1024 * 1024)).toFixed(1)} MB
              </span>
            ) : null}
          </div>

          {file ? (
            <div className="flex items-center gap-3">
              <Button type="button" variant="brand" onClick={upload} disabled={uploading}>
                {uploading ? <LoaderCircle className="animate-spin" /> : <ScanLine />}
                {uploading
                  ? t("Uploading {percent}%", { percent: progress })
                  : t("Upload PDF")}
              </Button>
              {uploading ? (
                <div className="h-1.5 w-40 overflow-hidden rounded-full bg-surface-alt">
                  <div
                    className="h-full bg-brand transition-[width]"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("This book already has extracted text, so its PDF cannot be replaced. Create a new version for a different file.")}
        </p>
      )}

      {error ? (
        <p className="rounded-2xl bg-[#f7e7e7] px-4 py-3 text-sm text-[#650707]">
          {t.text(error)}
        </p>
      ) : null}

      {sourced ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <Button
            type="button"
            variant="brand"
            onClick={start}
            disabled={!ready || starting}
          >
            {starting ? <LoaderCircle className="animate-spin" /> : <ScanLine />}
            {starting ? t("Starting…") : t("Extract chapters with AI")}
          </Button>
          <span className="text-sm text-muted-foreground">
            {t("Renders the pages to images, reads the contents page, then every page in batches of eight.")}
          </span>
        </div>
      ) : null}
    </Card>
  );
}
