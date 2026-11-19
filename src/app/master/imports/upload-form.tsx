"use client";

import * as React from "react";
import { useFormStatus } from "react-dom";
import { FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { emptyActionState } from "@/lib/form-state";
import { startQuestionImport } from "@/lib/import-actions";

export function ImportUploadForm() {
  const t = useT();
  const [state, formAction] = React.useActionState(
    startQuestionImport,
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
        <FileSpreadsheet className="size-6 text-muted-foreground" />
        <span className="text-sm font-medium">
          {fileName || t("Choose a CSV or XLSX file")}
        </span>
        <span className="text-xs text-muted-foreground">
          {t("Up to 2,000 rows and 8 MB per file.")}
        </span>
        <input
          type="file"
          name="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          required
          className="sr-only"
          onChange={(event) => setFileName(event.target.files?.[0]?.name ?? "")}
        />
      </label>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="ghost" size="sm">
          <a href="/api/master/imports/template" download>
            {t("Download CSV template")}
          </a>
        </Button>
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
      {pending ? <Loader2 className="animate-spin" /> : <Upload />}
      {pending ? t("Validating rows…") : t("Validate file")}
    </Button>
  );
}
