"use client";

import * as React from "react";
import { useFormStatus } from "react-dom";
import { Loader2, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { startQuestionExtraction } from "@/lib/extract-actions";
import { emptyActionState } from "@/lib/form-state";

export function ExtractUploadForm() {
  const t = useT();
  const [state, formAction] = React.useActionState(
    startQuestionExtraction,
    emptyActionState,
  );
  const [fileName, setFileName] = React.useState("");
  const [fileType, setFileType] = React.useState("");
  const [captureImages, setCaptureImages] = React.useState(false);
  const pdfBlocked = captureImages && fileType === "application/pdf";

  return (
    <form action={formAction} className="flex flex-col gap-3">
      {state.error ? (
        <p
          role="alert"
          className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {t.text(state.error)}
        </p>
      ) : null}

      <label className="flex items-start gap-3 rounded-2xl border border-border/70 bg-surface px-4 py-3">
        <input
          type="checkbox"
          name="captureImages"
          checked={captureImages}
          onChange={(event) => setCaptureImages(event.target.checked)}
          className="mt-0.5 size-4 accent-brand"
        />
        <span className="flex flex-col gap-0.5">
          <span className="text-sm font-medium">{t("Have image")}</span>
          <span className="text-xs text-muted-foreground">
            {t(
              "Pictures are cropped from the page and placed inside their question. Photos only — no PDFs.",
            )}
          </span>
        </span>
      </label>

      {pdfBlocked ? (
        <p role="alert" className="text-sm text-destructive">
          {t(
            "Have image needs a photo of the page, not a PDF. Choose an image or turn off Have image.",
          )}
        </p>
      ) : null}

      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-surface px-6 py-8 text-center transition hover:border-brand/50 hover:bg-brand-50/40">
        <ScanLine className="size-6 text-muted-foreground" />
        <span className="text-sm font-medium">
          {fileName ||
            (captureImages ? t("Choose a photo") : t("Choose a photo or PDF"))}
        </span>
        <span className="text-xs text-muted-foreground">
          {captureImages
            ? t(
                "PNG, JPEG, WebP or GIF photos · up to 10 MB. Reading usually takes up to a minute.",
              )
            : t(
                "PNG, JPEG, WebP or PDF · up to 10 MB. Reading usually takes up to a minute.",
              )}
        </span>
        <input
          type="file"
          name="file"
          accept={
            captureImages
              ? "image/png,image/jpeg,image/webp,image/gif"
              : ".pdf,image/png,image/jpeg,image/webp,image/gif,application/pdf"
          }
          required
          className="sr-only"
          onChange={(event) => {
            const picked = event.target.files?.[0];
            setFileName(picked?.name ?? "");
            setFileType(picked?.type ?? "");
          }}
        />
      </label>

      <div className="flex items-center justify-end">
        <SubmitButton disabled={pdfBlocked} />
      </div>
    </form>
  );
}

function SubmitButton({ disabled }: { disabled: boolean }) {
  const t = useT();
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      variant="brand"
      size="sm"
      disabled={pending || disabled}
    >
      {pending ? <Loader2 className="animate-spin" /> : <ScanLine />}
      {pending ? t("Reading the paper…") : t("Extract questions")}
    </Button>
  );
}
