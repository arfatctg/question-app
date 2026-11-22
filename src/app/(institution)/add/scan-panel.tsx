"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  FileText,
  GripVertical,
  Loader2,
  Plus,
  ScanLine,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useT } from "@/i18n/client";
import {
  createInstitutionScanBatch,
  readInstitutionScanPage,
  uploadInstitutionScanPage,
} from "@/lib/tenant-question-actions";

const MAX_PAGES = 20;
const MAX_BYTES = 10 * 1024 * 1024;

const SCAN_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
];

const MIME_BY_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  pdf: "application/pdf",
};

type PageStatus = "ready" | "uploading" | "reading" | "done" | "failed";

type PageRow = {
  id: string;
  file: File;
  preview: string | null;
  status: PageStatus;
  progress: number;
  questions: number;
  error: string | null;
};

function mimeOf(file: File) {
  if (file.type) return file.type;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXTENSION[extension] ?? "";
}

function isImage(file: File) {
  return mimeOf(file).startsWith("image/");
}

let nextId = 0;
function makeId() {
  nextId += 1;
  return `page-${nextId}`;
}

export function ScanPanel({
  configured,
  quota,
}: {
  configured: boolean;
  quota: {
    used: number;
    limit: number | null;
    remaining: number | null;
    resetsOn: string;
  };
}) {
  const t = useT();
  const router = useRouter();

  const [rows, setRows] = React.useState<PageRow[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [activePage, setActivePage] = React.useState(0);
  const [dragFrom, setDragFrom] = React.useState<number | null>(null);
  const [dragOver, setDragOver] = React.useState<number | null>(null);
  const [dropping, setDropping] = React.useState(false);

  const inputRef = React.useRef<HTMLInputElement>(null);
  const urls = React.useRef<string[]>([]);

  React.useEffect(() => {
    const created = urls.current;
    return () => {
      for (const url of created) URL.revokeObjectURL(url);
    };
  }, []);

  // Reading is one long request per page, so the bar creeps forward while it waits.
  React.useEffect(() => {
    if (!busy) return;
    const timer = window.setInterval(() => {
      setRows((prev) =>
        prev.map((row) =>
          row.status === "reading" || row.status === "uploading"
            ? {
                ...row,
                progress: Math.min(
                  94,
                  row.progress + (94 - row.progress) * 0.12,
                ),
              }
            : row,
        ),
      );
    }, 700);
    return () => window.clearInterval(timer);
  }, [busy]);

  const exhausted =
    quota.limit === 0 || (quota.remaining !== null && quota.remaining <= 0);
  const disabled = !configured || exhausted;

  function addFiles(list: FileList | File[] | null) {
    if (!list) return;
    const incoming = Array.from(list);
    setError(null);

    const accepted: PageRow[] = [];
    for (const file of incoming) {
      if (!SCAN_MIME_TYPES.includes(mimeOf(file))) {
        setError(t("Upload a PNG, JPEG, WebP, GIF or PDF file."));
        continue;
      }
      if (file.size > MAX_BYTES) {
        setError(t("{name} is larger than 10 MB.", { name: file.name }));
        continue;
      }
      let preview: string | null = null;
      if (isImage(file)) {
        preview = URL.createObjectURL(file);
        urls.current.push(preview);
      }
      accepted.push({
        id: makeId(),
        file,
        preview,
        status: "ready",
        progress: 0,
        questions: 0,
        error: null,
      });
    }

    setRows((prev) => {
      const next = [...prev, ...accepted];
      if (next.length > MAX_PAGES) {
        setError(t("A scan can hold up to {count} pages.", { count: MAX_PAGES }));
      }
      return next.slice(0, MAX_PAGES);
    });
    if (inputRef.current) inputRef.current.value = "";
  }

  function removeRow(id: string) {
    setRows((prev) => {
      const row = prev.find((item) => item.id === id);
      if (row?.preview) URL.revokeObjectURL(row.preview);
      return prev.filter((item) => item.id !== id);
    });
  }

  function moveRow(from: number, to: number) {
    setRows((prev) => {
      if (from === to || from < 0 || to < 0 || from >= prev.length || to >= prev.length) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }

  function patchRow(id: string, patch: Partial<PageRow>) {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  }

  async function startReading() {
    if (disabled || busy || rows.length === 0) return;
    setBusy(true);
    setError(null);
    setActivePage(0);

    const batch = await createInstitutionScanBatch({
      files: rows.map((row) => ({
        name: row.file.name,
        mimeType: mimeOf(row.file),
      })),
    });
    if (!batch.ok) {
      setError(batch.error);
      setBusy(false);
      return;
    }

    const snapshot = rows;
    let readCount = 0;
    let failed = 0;

    for (let index = 0; index < snapshot.length; index += 1) {
      const row = snapshot[index];
      setActivePage(index);
      patchRow(row.id, { status: "uploading", progress: 6 });

      const form = new FormData();
      form.append("file", row.file);
      const uploaded = await uploadInstitutionScanPage(batch.jobId, index, form);
      if (!uploaded.ok) {
        failed += 1;
        patchRow(row.id, {
          status: "failed",
          progress: 100,
          error: uploaded.error,
        });
        continue;
      }

      patchRow(row.id, { status: "reading", progress: 18 });
      const read = await readInstitutionScanPage(batch.jobId, index);
      if (!read.ok) {
        failed += 1;
        patchRow(row.id, {
          status: "failed",
          progress: 100,
          error: read.error,
        });
        continue;
      }

      readCount += 1;
      patchRow(row.id, {
        status: "done",
        progress: 100,
        questions: read.questions,
      });
    }

    setBusy(false);
    if (readCount === 0) {
      setError(
        t(
          "No page could be read. Check the images and try again — failed pages are not charged.",
        ),
      );
      return;
    }
    if (failed > 0) {
      setError(
        t.plural(failed, {
          one: "{count} page could not be read. You can review the rest now and scan it again.",
          other: "{count} pages could not be read. You can review the rest now and scan them again.",
        }),
      );
    }
    router.push(`/add/extractions/${batch.jobId}`);
  }

  const overall =
    rows.length === 0
      ? 0
      : Math.round(
          rows.reduce((sum, row) => sum + row.progress, 0) / rows.length,
        );
  const readingRow = rows[activePage];

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
      <Card>
        <CardHeader>
          <CardTitle>{t("Scan a question paper")}</CardTitle>
          <CardDescription>
            {t(
              "Add every page of the paper, put them in order, and the AI reads each page in turn. Nothing is saved until you check each question and submit it yourself.",
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {!configured ? (
            <p className="rounded-2xl bg-surface px-4 py-3 text-sm text-muted-foreground">
              {t(
                "Question scanning has not been set up by the platform team yet. You can still add questions by hand.",
              )}
            </p>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              {t.text(error)}
            </p>
          ) : null}

          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDropping(true);
            }}
            onDragLeave={() => setDropping(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDropping(false);
              if (!busy) addFiles(event.dataTransfer.files);
            }}
            className={`flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed px-6 py-8 text-center transition ${
              dropping
                ? "border-brand bg-brand-50/60"
                : "border-border bg-surface"
            }`}
          >
            <UploadCloud className="size-6 text-muted-foreground" />
            <p className="text-sm font-medium">
              {t("Drop pages here, or choose files")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("PNG, JPEG, WebP or PDF · up to 10 MB each.")}
            </p>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".pdf,image/png,image/jpeg,image/webp,image/gif,application/pdf"
              disabled={disabled || busy || rows.length >= MAX_PAGES}
              className="sr-only"
              onChange={(event) => addFiles(event.target.files)}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || busy || rows.length >= MAX_PAGES}
              onClick={() => inputRef.current?.click()}
            >
              <Plus />
              {t("Add pages")}
            </Button>
          </div>

          {rows.length > 0 ? (
            <ol className="flex flex-col gap-2">
              {rows.map((row, index) => {
                const movable = !busy && row.status === "ready";
                return (
                  <li
                    key={row.id}
                    draggable={movable}
                    onDragStart={() => setDragFrom(index)}
                    onDragEnd={() => {
                      setDragFrom(null);
                      setDragOver(null);
                    }}
                    onDragOver={(event) => {
                      if (!movable || dragFrom === null) return;
                      event.preventDefault();
                      setDragOver(index);
                      if (dragFrom !== index) {
                        moveRow(dragFrom, index);
                        setDragFrom(index);
                      }
                    }}
                    onDragLeave={() => setDragOver((prev) => (prev === index ? null : prev))}
                    className={`flex items-center gap-3 rounded-2xl border bg-card p-3 transition ${
                      dragOver === index
                        ? "border-brand/60"
                        : "border-border/70"
                    }`}
                  >
                    <span
                      className={`flex items-center text-muted-foreground ${
                        movable ? "cursor-grab" : "opacity-40"
                      }`}
                      aria-label={t("Drag to reorder")}
                    >
                      <GripVertical className="size-4" />
                    </span>

                    <div className="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border/70 bg-surface">
                      {row.preview ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={row.preview}
                          alt={t("Page {number}", { number: index + 1 })}
                          className="size-full object-cover"
                        />
                      ) : (
                        <FileText className="size-5 text-muted-foreground" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium">
                          {t("Page {number}", { number: index + 1 })}
                        </span>
                        <PageBadge status={row.status} questions={row.questions} />
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        {row.file.name}
                      </p>
                      {row.status === "ready" ? null : (
                        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface">
                          <div
                            className={`h-full rounded-full transition-all ${
                              row.status === "failed"
                                ? "bg-destructive"
                                : row.status === "done"
                                  ? "bg-emerald-500"
                                  : "bg-brand"
                            }`}
                            style={{ width: `${row.progress}%` }}
                          />
                        </div>
                      )}
                      {row.error ? (
                        <p className="mt-1 text-xs text-destructive">
                          {t.text(row.error)}
                        </p>
                      ) : null}
                    </div>

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={!movable}
                      aria-label={t("Remove")}
                      onClick={() => removeRow(row.id)}
                    >
                      <Trash2 />
                    </Button>
                  </li>
                );
              })}
            </ol>
          ) : null}

          {rows.length > 0 ? (
            <div className="flex flex-col gap-3 border-t border-border/70 pt-4">
              {busy ? (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                    <span>
                      {readingRow?.status === "uploading"
                        ? t("Uploading page {current} of {total}…", {
                            current: activePage + 1,
                            total: rows.length,
                          })
                        : t("Reading page {current} of {total}…", {
                            current: activePage + 1,
                            total: rows.length,
                          })}
                    </span>
                    <span>{overall}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-surface">
                    <div
                      className="h-full rounded-full bg-brand transition-all"
                      style={{ width: `${overall}%` }}
                    />
                  </div>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">
                  {t(
                    "Each page counts as one scan. A page that fails to read is refunded.",
                  )}
                </p>
                <Button
                  type="button"
                  variant="brand"
                  disabled={disabled || busy}
                  onClick={startReading}
                >
                  {busy ? <Loader2 className="animate-spin" /> : <ScanLine />}
                  {busy
                    ? t("Reading pages…")
                    : t.plural(rows.length, {
                        one: "Read {count} page",
                        other: "Read {count} pages",
                      })}
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <aside className="flex flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>{t("Your scan allowance")}</CardTitle>
            <CardDescription>
              {t(
                "Scans are counted per page and reset every month.",
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-muted-foreground">
                {t("Used this month")}
              </span>
              <Badge variant={exhausted ? "danger" : "muted"}>
                {quota.limit === null
                  ? t("{used} scans · unlimited", { used: quota.used })
                  : t("{used} of {limit}", {
                      used: quota.used,
                      limit: quota.limit,
                    })}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {t("Resets {date}.", { date: quota.resetsOn })}
            </p>
            {quota.remaining !== null && quota.remaining > 0 ? (
              <p className="text-sm">
                {t.plural(quota.remaining, {
                  one: "{count} scan left.",
                  other: "{count} scans left.",
                })}
              </p>
            ) : null}
            {exhausted && quota.limit !== 0 ? (
              <p className="text-sm text-destructive">
                {t(
                  "You have used every scan for this month. Ask the platform team for a larger plan, or add questions by hand.",
                )}
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("How review works")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="flex flex-col gap-2 text-sm text-muted-foreground">
              <li>{t("1. Add every page and drag them into reading order.")}</li>
              <li>
                {t("2. Read the pages — each one is checked against its image.")}
              </li>
              <li>{t("3. Tick the questions that are correct and place them.")}</li>
              <li>
                {t(
                  "4. Submit — you can send questions to a paper, keep them in your library, or both.",
                )}
              </li>
            </ol>
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}

function PageBadge({
  status,
  questions,
}: {
  status: PageStatus;
  questions: number;
}) {
  const t = useT();
  if (status === "ready") {
    return <Badge variant="muted">{t("Ready")}</Badge>;
  }
  if (status === "uploading") {
    return <Badge variant="muted">{t("Uploading…")}</Badge>;
  }
  if (status === "reading") {
    return <Badge variant="muted">{t("Reading…")}</Badge>;
  }
  if (status === "failed") {
    return <Badge variant="danger">{t("Failed")}</Badge>;
  }
  return (
    <Badge variant="success">
      {t.plural(questions, {
        one: "{count} question",
        other: "{count} questions",
      })}
    </Badge>
  );
}
