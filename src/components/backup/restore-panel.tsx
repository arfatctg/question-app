"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { FileUp, LoaderCircle, TriangleAlert } from "lucide-react";

import { CategoryPicker, type CategoryChoice } from "@/components/backup/category-picker";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useLocale, useT } from "@/i18n/client";
import { formatDateTime } from "@/i18n/format";
import type { Translate } from "@/i18n/translate";
import { startRestore } from "@/lib/backup-actions";
import type { RestoreManifest } from "@/lib/backup/restorer";
import type { BackupCategoryKey, TransferScope } from "@/lib/backup/types";
import { emptyActionState } from "@/lib/form-state";

function formatBytes(bytes: number) {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value < 10 && unit > 0 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

function uploadError(t: Translate, xhr: XMLHttpRequest) {
  try {
    const body = JSON.parse(xhr.responseText) as { error?: unknown };
    if (typeof body.error === "string" && body.error) return body.error;
  } catch {
    // fall through to the generic message
  }
  return xhr.status === 413
    ? t("That file is too large for the server to accept.")
    : t("The file could not be uploaded. Try again.");
}

type RestorePanelProps = {
  scope: TransferScope;
  choices: CategoryChoice[];
};

export function RestorePanel({ scope, choices }: RestorePanelProps) {
  const t = useT();
  const locale = useLocale();
  const [state, formAction, pending] = useActionState(startRestore, emptyActionState);
  const [fileName, setFileName] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [uploaded, setUploaded] = useState<{
    jobId: string;
    manifest: RestoreManifest;
  } | null>(null);
  const [picked, setPicked] = useState<BackupCategoryKey[]>([]);
  const [acknowledged, setAcknowledged] = useState(false);
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const confirmId = useId();
  const ackId = useId();

  useEffect(() => () => xhrRef.current?.abort(), []);

  const available = new Set(uploaded?.manifest.categories ?? []);
  const offered = choices.filter((choice) => available.has(choice.key));

  function reset() {
    xhrRef.current?.abort();
    setFileName(null);
    setUploading(false);
    setPercent(0);
    setError(null);
    setUploaded(null);
    setPicked([]);
    setAcknowledged(false);
    setTyped("");
    setOpen(false);
  }

  function startUpload(file: File) {
    xhrRef.current?.abort();

    setFileName(file.name);
    setUploading(true);
    setPercent(0);
    setError(null);
    setUploaded(null);
    setPicked([]);
    setAcknowledged(false);

    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;
    xhr.open("POST", `/api/backup/restore/upload?scope=${scope}`);
    xhr.setRequestHeader("Content-Type", "application/x-ndjson");
    xhr.setRequestHeader("x-file-name", encodeURIComponent(file.name));

    xhr.upload.onprogress = (event) => {
      if (xhrRef.current !== xhr || !event.lengthComputable) return;
      setPercent(Math.min(100, Math.round((event.loaded / event.total) * 100)));
    };

    xhr.onload = () => {
      if (xhrRef.current !== xhr) return;
      setUploading(false);

      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const data = JSON.parse(xhr.responseText) as {
            jobId: string;
            manifest: RestoreManifest;
          };
          setUploaded(data);
          setPicked(data.manifest.categories);
          setPercent(100);
          return;
        } catch {
          setError(
            t("The server's answer could not be read. Choose the file again."),
          );
          return;
        }
      }

      setError(uploadError(t, xhr));
    };

    xhr.onerror = () => {
      if (xhrRef.current !== xhr) return;
      setUploading(false);
      setError(
        t("The upload failed. Check the connection and try again."),
      );
    };

    xhr.onabort = () => {
      if (xhrRef.current === xhr) setUploading(false);
    };

    xhr.send(file);
  }

  function onPick(file: File | undefined) {
    if (!file || uploading) return;
    startUpload(file);
  }

  const manifest = uploaded?.manifest ?? null;
  const categoryCounts = manifest
    ? offered
        .map((choice) => ({ ...choice, count: manifest.counts[choice.key] ?? 0 }))
        .filter((choice) => choice.count > 0)
    : [];

  return (
    <Card className="flex flex-col gap-5 p-5">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">
          {t("Restore from a backup")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t(
            "The selected data is replaced with what the file holds. Anything in those categories that the file does not contain is removed.",
          )}
        </p>
      </div>

      {!uploaded ? (
        <div className="flex flex-col gap-3">
          <label
            htmlFor="backup-file"
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              onPick(event.dataTransfer.files?.[0]);
            }}
            className={
              dragging
                ? "flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-primary bg-surface px-6 py-10 text-center"
                : "flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-border bg-surface px-6 py-10 text-center transition hover:border-primary"
            }
          >
            <span className="flex size-11 items-center justify-center rounded-full bg-white text-brand">
              {uploading ? (
                <LoaderCircle className="size-5 animate-spin" />
              ) : (
                <FileUp className="size-5" />
              )}
            </span>
            <span className="text-sm font-medium">
              {uploading
                ? t("Uploading {file}…", {
                    file: fileName ?? t("file"),
                  })
                : fileName
                  ? fileName
                  : t("Choose a backup file or drop it here")}
            </span>
            <span className="text-xs text-muted-foreground">
              {t("A {extension} file made by this app", {
                extension: ".qab.jsonl",
              })}
            </span>
            <input
              id="backup-file"
              type="file"
              accept=".qab.jsonl,.jsonl,application/x-ndjson"
              className="sr-only"
              disabled={uploading}
              onChange={(event) => {
                onPick(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </label>

          {uploading || (percent > 0 && !uploaded) ? (
            <div className="flex flex-col gap-2">
              <div className="h-2 overflow-hidden rounded-full bg-surface-alt">
                <div
                  className="h-full bg-brand transition-[width] duration-300"
                  style={{ width: `${percent}%` }}
                />
              </div>
              <span className="text-xs text-muted-foreground">
                {t("{percent}% uploaded", { percent })}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      {uploaded && manifest ? (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">
                {fileName ?? t("Backup file")}
              </p>
              <span className="text-xs text-muted-foreground">
                {formatBytes(manifest.sizeBytes)}
              </span>
            </div>
            <dl className="grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
              <div>
                <dt className="inline font-medium text-foreground">
                  {t("Taken:")}{" "}
                </dt>
                <dd className="inline">
                  {formatDateTime(locale, new Date(manifest.createdAt))}
                </dd>
              </div>
              <div>
                <dt className="inline font-medium text-foreground">
                  {t("From:")}{" "}
                </dt>
                <dd className="inline">
                  {manifest.institution?.name ?? t("Platform")}
                </dd>
              </div>
              <div>
                <dt className="inline font-medium text-foreground">
                  {t("Images:")}{" "}
                </dt>
                <dd className="inline">
                  {t("{count} files · {size}", {
                    count: manifest.mediaFiles,
                    size: formatBytes(manifest.mediaBytes),
                  })}
                </dd>
              </div>
              <div>
                <dt className="inline font-medium text-foreground">
                  {t("Rows:")}{" "}
                </dt>
                <dd className="inline">
                  {Object.values(manifest.counts)
                    .reduce((total, count) => total + count, 0)
                    .toLocaleString()}
                </dd>
              </div>
            </dl>
            <div className="flex flex-wrap gap-2">
              {categoryCounts.map((category) => (
                <span
                  key={category.key}
                  className="rounded-full bg-white px-3 py-1 text-xs text-muted-foreground"
                >
                  {t.text(category.label)}: {category.count.toLocaleString()}
                </span>
              ))}
            </div>
          </div>

          {manifest.warnings.length > 0 ? (
            <div className="rounded-2xl bg-[#fbf0dc] px-4 py-3 text-sm text-[#7a4a00]">
              <p className="font-medium">{t("Warnings from the file")}</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {manifest.warnings.slice(0, 8).map((warning, index) => (
                  <li key={`${index}-${warning.slice(0, 24)}`}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="flex flex-col gap-3">
            <p className="text-sm font-medium">{t("What to restore")}</p>
            <CategoryPicker
              choices={offered}
              value={picked}
              onChange={setPicked}
              disabled={pending}
            />
          </div>

          <div className="flex items-start gap-3 rounded-2xl border border-border bg-white p-4">
            <Checkbox
              id={ackId}
              checked={acknowledged}
              disabled={pending}
              onCheckedChange={(next) => setAcknowledged(next === true)}
            />
            <label htmlFor={ackId} className="cursor-pointer text-sm">
              {t(
                "I understand this replaces the selected data for {institution} and cannot be undone.",
                {
                  institution:
                    manifest.institution?.name ?? t("the platform"),
                },
              )}
            </label>
          </div>

          {state.error ? (
            <p className="flex items-start gap-2 rounded-2xl bg-[#f7e7e7] px-4 py-3 text-sm text-[#650707]">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              <span>{t.text(state.error)}</span>
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="brand"
              disabled={picked.length === 0 || !acknowledged || pending}
              onClick={() => {
                setTyped("");
                setOpen(true);
              }}
            >
              {t("Start restore")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={reset}
            >
              {t("Choose another file")}
            </Button>
          </div>

          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t("Replace data from this file?")}</DialogTitle>
                <DialogDescription>
                  {t(
                    "{picked} of {offered} categories will be replaced for {institution}. Rows that are not in the file are deleted. A safety copy is taken first, so you can go back from History.",
                    {
                      picked: picked.length,
                      offered: offered.length,
                      institution:
                        manifest.institution?.name ?? t("the platform"),
                    },
                  )}
                </DialogDescription>
              </DialogHeader>

              <form action={formAction} className="flex flex-col gap-4">
                <input type="hidden" name="scope" value={scope} />
                <input type="hidden" name="jobId" value={uploaded.jobId} />
                <input
                  type="hidden"
                  name="acknowledged"
                  value={acknowledged ? "yes" : ""}
                />
                {picked.map((key) => (
                  <input key={key} type="hidden" name="category" value={key} />
                ))}

                <div className="flex flex-col gap-1.5">
                  <label htmlFor={confirmId} className="text-sm font-medium">
                    {t("Type RESTORE to confirm")}
                  </label>
                  <Input
                    id={confirmId}
                    value={typed}
                    autoComplete="off"
                    spellCheck={false}
                    disabled={pending}
                    onChange={(event) => setTyped(event.target.value)}
                  />
                </div>

                {state.error ? (
                  <p className="flex items-start gap-2 rounded-2xl bg-[#f7e7e7] px-4 py-3 text-sm text-[#650707]">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                    <span>{t.text(state.error)}</span>
                  </p>
                ) : null}

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() => setOpen(false)}
                  >
                    {t("Cancel")}
                  </Button>
                  <Button
                    type="submit"
                    variant="destructive"
                    disabled={
                      pending ||
                      picked.length === 0 ||
                      typed.trim().toUpperCase() !== "RESTORE"
                    }
                  >
                    {pending ? (
                      <>
                        <LoaderCircle className="animate-spin" />
                        {t("Starting…")}
                      </>
                    ) : (
                      t("Restore now")
                    )}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      ) : null}

      {error ? (
        <p className="flex items-start gap-2 rounded-2xl bg-[#f7e7e7] px-4 py-3 text-sm text-[#650707]">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <span>{t.text(error)}</span>
        </p>
      ) : null}
    </Card>
  );
}
