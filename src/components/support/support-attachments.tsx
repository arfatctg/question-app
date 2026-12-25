"use client";

import * as React from "react";
import { FileText, Loader2, Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { renderMathInHtml } from "@/lib/math";
import { sanitizeRichHtml } from "@/lib/questions";

export type SupportAttachmentItem = {
  id?: string;
  url: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
};

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_FILES = 5;
const ALLOWED_CLIENT_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SupportAttachmentUploader({
  attachments,
  onChange,
  disabled,
}: {
  attachments: SupportAttachmentItem[];
  onChange: React.Dispatch<React.SetStateAction<SupportAttachmentItem[]>>;
  disabled?: boolean;
}) {
  const [uploading, setUploading] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  async function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const remaining = MAX_FILES - attachments.length;
    if (remaining <= 0) {
      toast.error(`You can attach up to ${MAX_FILES} files per message.`);
      return;
    }

    const files = Array.from(fileList).slice(0, remaining);
    setUploading(true);
    try {
      for (const file of files) {
        if (file.size <= 0) {
          toast.error(`${file.name} is empty.`);
          continue;
        }
        if (file.size > MAX_FILE_BYTES) {
          toast.error(`${file.name} exceeds the 5 MB limit.`);
          continue;
        }
        if (file.type && !ALLOWED_CLIENT_TYPES.has(file.type.toLowerCase())) {
          toast.error(
            `${file.name} is not supported. Only PNG, JPEG, WebP, GIF, and PDF files are allowed.`,
          );
          continue;
        }

        const formData = new FormData();
        formData.append("file", file);
        const res = await fetch("/api/support/upload", {
          method: "POST",
          body: formData,
        });
        const data = (await res.json().catch(() => ({}))) as {
          url?: string;
          fileName?: string;
          mimeType?: string;
          sizeBytes?: number;
          error?: string;
        };
        if (!res.ok || !data.url) {
          toast.error(data.error ?? `Failed to upload ${file.name}.`);
          continue;
        }
        onChange((prev) => [
          ...prev,
          {
            url: data.url!,
            fileName: data.fileName ?? file.name,
            mimeType: data.mimeType ?? file.type,
            sizeBytes: data.sizeBytes ?? file.size,
          },
        ]);
      }
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,image/png,image/jpeg,image/webp,image/gif,application/pdf"
          className="hidden"
          disabled={disabled || uploading || attachments.length >= MAX_FILES}
          onChange={(e) => handleFiles(e.target.files)}
        />
        <button
          type="button"
          disabled={disabled || uploading || attachments.length >= MAX_FILES}
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-surface disabled:opacity-50"
        >
          {uploading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Paperclip className="size-3.5" />
          )}
          {uploading ? "Verifying & uploading…" : "Attach screenshots or PDFs"}
        </button>
        <span className="text-[11px] text-muted-foreground">
          PNG, JPEG, WebP, GIF, PDF · max 5 MB each (up to {MAX_FILES})
        </span>
      </div>

      {attachments.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {attachments.map((att, idx) => {
            const isPdf = att.mimeType === "application/pdf";
            return (
              <div
                key={`${att.url}-${idx}`}
                className="flex items-center gap-2 rounded-xl border border-border/80 bg-background px-2.5 py-1.5 text-xs"
              >
                {isPdf ? (
                  <FileText className="size-4 shrink-0 text-red-600" />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={att.url}
                    alt={att.fileName}
                    className="size-7 shrink-0 rounded object-cover"
                  />
                )}
                <div className="min-w-0 max-w-[160px]">
                  <div className="truncate font-medium">{att.fileName}</div>
                  <div className="text-[10px] text-muted-foreground tabular-nums">
                    {formatBytes(att.sizeBytes)}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${att.fileName}`}
                  onClick={() =>
                    onChange((prev) => prev.filter((_, i) => i !== idx))
                  }
                  className="rounded-full p-0.5 text-muted-foreground hover:bg-surface hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export function SupportAttachmentList({
  attachments,
}: {
  attachments: SupportAttachmentItem[];
}) {
  if (!attachments.length) return null;
  return (
    <div className="mt-2.5 flex flex-wrap gap-2">
      {attachments.map((att, idx) => {
        const isPdf = att.mimeType === "application/pdf";
        if (isPdf) {
          return (
            <a
              key={att.id ?? `${att.url}-${idx}`}
              href={att.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-border/80 bg-background px-3 py-2 text-xs font-medium text-foreground transition hover:bg-surface"
            >
              <FileText className="size-4 shrink-0 text-red-600" />
              <span className="max-w-[200px] truncate">{att.fileName}</span>
              <span className="text-[10px] text-muted-foreground tabular-nums">
                ({formatBytes(att.sizeBytes)})
              </span>
            </a>
          );
        }
        return (
          <a
            key={att.id ?? `${att.url}-${idx}`}
            href={att.url}
            target="_blank"
            rel="noopener noreferrer"
            className="group overflow-hidden rounded-xl border border-border/80 bg-background transition hover:border-primary/50"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={att.url}
              alt={att.fileName}
              className="h-24 w-32 object-cover transition group-hover:scale-[1.02]"
            />
            <div className="max-w-[128px] truncate px-2 py-1 text-[10px] text-muted-foreground">
              {att.fileName}
            </div>
          </a>
        );
      })}
    </div>
  );
}

export function SupportRichBody({ html }: { html: string }) {
  const rendered = React.useMemo(
    () => renderMathInHtml(sanitizeRichHtml(html)),
    [html],
  );
  return (
    <div
      className="prose prose-sm max-w-none text-sm leading-relaxed text-foreground [&_ol]:list-decimal [&_ol]:pl-5 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-border [&_th]:bg-surface [&_th]:px-2 [&_th]:py-1 [&_ul]:list-disc [&_ul]:pl-5"
      dangerouslySetInnerHTML={{ __html: rendered }}
    />
  );
}
