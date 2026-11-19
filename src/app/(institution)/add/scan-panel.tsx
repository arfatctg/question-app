"use client";

import * as React from "react";
import { useFormStatus } from "react-dom";
import { FileText, Loader2, ScanLine } from "lucide-react";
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
import { emptyActionState } from "@/lib/form-state";
import { startInstitutionExtraction } from "@/lib/tenant-question-actions";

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
  const [state, formAction] = React.useActionState(
    startInstitutionExtraction,
    emptyActionState,
  );
  const [fileName, setFileName] = React.useState("");

  const exhausted =
    quota.limit === 0 || (quota.remaining !== null && quota.remaining <= 0);
  const disabled = !configured || exhausted;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
      <Card>
        <CardHeader>
          <CardTitle>{t("Scan a question paper")}</CardTitle>
          <CardDescription>
            {t(
              "Upload a photo or PDF of a printed paper. The AI reads it and fills a review form — nothing is saved until you check each question and submit it yourself.",
            )}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!configured ? (
            <p className="mb-4 rounded-2xl bg-surface px-4 py-3 text-sm text-muted-foreground">
              {t(
                "Question scanning has not been set up by the platform team yet. You can still add questions by hand.",
              )}
            </p>
          ) : null}

          <form action={formAction} className="flex flex-col gap-4">
            {state.error ? (
              <p
                role="alert"
                className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
              >
                {t.text(state.error)}
              </p>
            ) : null}

            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-surface px-6 py-10 text-center transition hover:border-brand/50 hover:bg-brand-50/40 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60">
              {fileName ? (
                <FileText className="size-6 text-muted-foreground" />
              ) : (
                <ScanLine className="size-6 text-muted-foreground" />
              )}
              <span className="text-sm font-medium">
                {fileName || t("Choose a photo or PDF")}
              </span>
              <span className="text-xs text-muted-foreground">
                {t(
                  "PNG, JPEG, WebP or PDF · up to 10 MB. Reading usually takes up to a minute.",
                )}
              </span>
              <input
                type="file"
                name="file"
                accept=".pdf,image/png,image/jpeg,image/webp,image/gif,application/pdf"
                required
                disabled={disabled}
                className="sr-only"
                onChange={(event) =>
                  setFileName(event.target.files?.[0]?.name ?? "")
                }
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                {t(
                  "Text-based PDFs read best. For photos, keep the page flat and evenly lit.",
                )}
              </p>
              <SubmitButton disabled={disabled || !fileName} />
            </div>
          </form>
        </CardContent>
      </Card>

      <aside className="flex flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>{t("Your scan allowance")}</CardTitle>
            <CardDescription>
              {t("Scans are counted per institution and reset every month.")}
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
              <li>{t("1. Upload the paper and wait for the read.")}</li>
              <li>{t("2. Check each question against the original file.")}</li>
              <li>{t("3. Tick the ones that are correct and place them.")}</li>
              <li>{t("4. Submit — only ticked questions join your library.")}</li>
            </ol>
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}

function SubmitButton({ disabled }: { disabled: boolean }) {
  const t = useT();
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="brand" disabled={pending || disabled}>
      {pending ? <Loader2 className="animate-spin" /> : <ScanLine />}
      {pending ? t("Reading the paper…") : t("Read the paper")}
    </Button>
  );
}
