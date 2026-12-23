"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Camera,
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

export const MAX_SCAN_PAGES = 20;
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
  found: number;
  error: string | null;
};

export type ScanUploaderReporter = {
  uploading: (index: number) => void;
  reading: (index: number) => void;
  done: (index: number, found: number) => void;
  failed: (index: number, error: string) => void;
};

export type ScanUploaderStart = (
  files: File[],
  report: ScanUploaderReporter,
  options: { captureImages: boolean },
) => Promise<
  | { ok: true; path: string; note?: string }
  | { ok: false; error: string }
>;

export type ScanUploaderQuota = {
  used: number;
  limit: number | null;
  remaining: number | null;
  resetsOn: string;
};

export function scanMimeOf(file: File) {
  if (file.type) return file.type;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXTENSION[extension] ?? "";
}

const mimeOf = scanMimeOf;

function isImage(file: File) {
  return mimeOf(file).startsWith("image/");
}

let nextId = 0;
function makeId() {
  nextId += 1;
  return `page-${nextId}`;
}

/**
 * The page picker, ordering and progress shared by the 6–12 and primary scans.
 * Each caller supplies its own create/upload/read actions through `start`.
 */
export function ScanUploader({
  title,
  description,
  configured,
  quota,
  steps,
  countLabel,
  start,
  imageCapture,
  onComplete,
}: {
  title: string;
  description: string;
  configured: boolean;
  quota: ScanUploaderQuota;
  steps: string[];
  countLabel: (count: number) => string;
  start: ScanUploaderStart;
  /** Omitted by scans that do not offer picture cropping. */
  imageCapture?: { checked: boolean; onChange: (checked: boolean) => void };
  /** Overrides default router navigation when used inside a modal. */
  onComplete?: (result: { path: string; note?: string }) => void;
}) {
  const t = useT();
  const router = useRouter();
  const capture = imageCapture?.checked === true;

  const [rows, setRows] = React.useState<PageRow[]>([]);
  const pdfBlocked =
    capture && rows.some((row) => mimeOf(row.file) === "application/pdf");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [activePage, setActivePage] = React.useState(0);
  const [dragFrom, setDragFrom] = React.useState<number | null>(null);
  const [dragOver, setDragOver] = React.useState<number | null>(null);
  const [dropping, setDropping] = React.useState(false);
  const [qrSession, setQrSession] = React.useState<{
    sessionId: string;
    token: string;
    qrDataUrl: string;
  } | null>(null);
  const seenRemoteRef = React.useRef<Set<string>>(new Set());

  const inputRef = React.useRef<HTMLInputElement>(null);
  const urls = React.useRef<string[]>([]);

  React.useEffect(() => {
    const created = urls.current;
    return () => {
      for (const url of created) URL.revokeObjectURL(url);
    };
  }, []);

  const exhausted =
    quota.limit === 0 || (quota.remaining !== null && quota.remaining <= 0);
  const disabled = !configured || exhausted;

  React.useEffect(() => {
    if (disabled || qrSession) return;
    let cancelled = false;
    fetch("/api/students/scan-session", { method: "POST" })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: { sessionId: string; token: string; qrDataUrl: string } | null,
        ) => {
          if (!cancelled && data?.sessionId) {
            setQrSession(data);
          }
        },
      )
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [disabled, qrSession]);

  React.useEffect(() => {
    if (disabled || busy || !qrSession) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch(
          `/api/students/scan-session/${encodeURIComponent(qrSession.sessionId)}?token=${encodeURIComponent(qrSession.token)}`,
          { cache: "no-store" },
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          photos?: { name: string; url: string }[];
        };
        if (cancelled || !Array.isArray(data.photos)) return;
        const fresh = data.photos.filter(
          (p) => !seenRemoteRef.current.has(p.name),
        );
        if (fresh.length === 0) return;

        const fetched: File[] = [];
        for (const p of fresh) {
          seenRemoteRef.current.add(p.name);
          const imgRes = await fetch(p.url, { cache: "no-store" });
          if (!imgRes.ok || cancelled) continue;
          const blob = await imgRes.blob();
          fetched.push(
            new File([blob], p.name, { type: blob.type || "image/jpeg" }),
          );
        }
        if (!cancelled && fetched.length > 0) {
          addFilesRef.current(fetched);
        }
      } catch {
        // Ignore transient polling errors
      }
    };
    const timer = window.setInterval(() => void poll(), 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [disabled, busy, qrSession]);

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
      if (capture && mimeOf(file) === "application/pdf") {
        setError(
          t(
            "Have image needs a photo of each page, not a PDF. Remove the PDF pages or turn off Have image.",
          ),
        );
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
        found: 0,
        error: null,
      });
    }

    setRows((prev) => {
      const next = [...prev, ...accepted];
      if (next.length > MAX_SCAN_PAGES) {
        setError(
          t("A scan can hold up to {count} pages.", { count: MAX_SCAN_PAGES }),
        );
      }
      return next.slice(0, MAX_SCAN_PAGES);
    });
    if (inputRef.current) inputRef.current.value = "";
  }

  const addFilesRef = React.useRef(addFiles);
  addFilesRef.current = addFiles;

  function removeRow(id: string) {
    setRows((prev) => {
      const row = prev.find((item) => item.id === id);
      if (row?.preview) URL.revokeObjectURL(row.preview);
      return prev.filter((item) => item.id !== id);
    });
  }

  function moveRow(from: number, to: number) {
    setRows((prev) => {
      if (
        from === to ||
        from < 0 ||
        to < 0 ||
        from >= prev.length ||
        to >= prev.length
      ) {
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

  async function begin() {
    if (disabled || busy || rows.length === 0 || pdfBlocked) return;
    setBusy(true);
    setError(null);
    setActivePage(0);
    setRows((prev) =>
      prev.map((row) => ({
        ...row,
        status: "ready",
        progress: 0,
        found: 0,
        error: null,
      })),
    );

    const snapshot = rows;
    const rowFor = (index: number) => snapshot[index];

    try {
      const result = await start(
        snapshot.map((row) => row.file),
        {
          uploading: (index) => {
            setActivePage(index);
            patchRow(rowFor(index).id, { status: "uploading", progress: 6 });
          },
          reading: (index) => {
            setActivePage(index);
            patchRow(rowFor(index).id, { status: "reading", progress: 18 });
          },
          done: (index, found) =>
            patchRow(rowFor(index).id, {
              status: "done",
              progress: 100,
              found,
            }),
          failed: (index, message) =>
            patchRow(rowFor(index).id, {
              status: "failed",
              progress: 100,
              error: message,
            }),
        },
        { captureImages: capture },
      );

      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (result.note) setError(result.note);
      if (onComplete) {
        onComplete({ path: result.path, note: result.note });
      } else {
        router.push(result.path);
      }
    } catch {
      setError(t("Could not reach the server."));
    } finally {
      setBusy(false);
    }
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
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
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

          {imageCapture ? (
            <label className="flex items-start gap-3 rounded-2xl border border-border/70 bg-surface px-4 py-3">
              <input
                type="checkbox"
                checked={imageCapture.checked}
                disabled={busy}
                onChange={(event) => imageCapture.onChange(event.target.checked)}
                className="mt-0.5 size-4 accent-brand"
              />
              <span className="flex flex-col gap-0.5">
                <span className="text-sm font-medium">{t("Have image")}</span>
                <span className="text-xs text-muted-foreground">
                  {t(
                    "Pictures are cropped from each page and placed inside their question. Photos only — no PDFs.",
                  )}
                </span>
              </span>
            </label>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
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
                {capture
                  ? t("PNG, JPEG, WebP or GIF photos · up to 10 MB each.")
                  : t("PNG, JPEG, WebP or PDF · up to 10 MB each.")}
              </p>
              <input
                ref={inputRef}
                type="file"
                multiple
                accept={
                  capture
                    ? "image/png,image/jpeg,image/webp,image/gif"
                    : ".pdf,image/png,image/jpeg,image/webp,image/gif,application/pdf"
                }
                disabled={disabled || busy || rows.length >= MAX_SCAN_PAGES}
                className="sr-only"
                onChange={(event) => addFiles(event.target.files)}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled || busy || rows.length >= MAX_SCAN_PAGES}
                onClick={() => inputRef.current?.click()}
              >
                <Plus />
                {t("Add pages")}
              </Button>
            </div>

            {!disabled ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-border/70 bg-white p-4 text-center">
                {qrSession?.qrDataUrl ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={qrSession.qrDataUrl}
                      alt="QR"
                      className="size-28"
                    />
                    <span className="mt-1.5 flex items-center gap-1 text-xs font-medium text-muted-foreground">
                      <Camera className="size-3.5" />
                      {t("Phone camera")}
                    </span>
                  </>
                ) : (
                  <Loader2 className="size-6 animate-spin text-muted-foreground" />
                )}
              </div>
            ) : null}
          </div>

          {rows.length > 0 ? (
            <ol className="flex flex-col gap-2">
              {rows.map((row, index) => {
                const movable =
                  !busy && (row.status === "ready" || row.status === "failed");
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
                    onDragLeave={() =>
                      setDragOver((prev) => (prev === index ? null : prev))
                    }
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
                        <PageBadge
                          status={row.status}
                          found={row.found}
                          countLabel={countLabel}
                        />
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
                      {capture &&
                      mimeOf(row.file) === "application/pdf" ? (
                        <p className="mt-1 text-xs text-destructive">
                          {t("Remove the PDF pages or turn off Have image.")}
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
                  disabled={disabled || busy || pdfBlocked}
                  onClick={begin}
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
              {t("Scans are counted per page and reset every month.")}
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
              {steps.map((step) => (
                <li key={step}>{t.text(step)}</li>
              ))}
            </ol>
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}

function PageBadge({
  status,
  found,
  countLabel,
}: {
  status: PageStatus;
  found: number;
  countLabel: (count: number) => string;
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
  return <Badge variant="success">{countLabel(found)}</Badge>;
}
