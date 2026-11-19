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

      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-surface px-6 py-8 text-center transition hover:border-brand/50 hover:bg-brand-50/40">
        <ScanLine className="size-6 text-muted-foreground" />
        <span className="text-sm font-medium">
          {fileName || t("Choose a photo or PDF")}
        </span>
        <span className="text-xs text-muted-foreground">
          {t("PNG, JPEG, WebP or PDF · up to 10 MB. Reading usually takes up to a minute.")}
        </span>
        <input
          type="file"
          name="file"
          accept=".pdf,image/png,image/jpeg,image/webp,image/gif,application/pdf"
          required
          className="sr-only"
          onChange={(event) => setFileName(event.target.files?.[0]?.name ?? "")}
        />
      </label>

      <div className="flex items-center justify-end">
        <SubmitButton />
      </div>
    </form>
  );
}

function SubmitButton() {
  const t = useT();
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="brand" size="sm" disabled={pending}>
      {pending ? <Loader2 className="animate-spin" /> : <ScanLine />}
      {pending ? t("Reading the paper…") : t("Extract questions")}
    </Button>
  );
}
