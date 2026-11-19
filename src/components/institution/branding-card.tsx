"use client";

import * as React from "react";
import { Check, Loader2, Palette, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { ActionDialog } from "@/components/master/action-dialog";
import { ActionForm } from "@/components/master/action-form";
import { Field } from "@/components/master/form-fields";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  INK,
  THEME_PRESETS,
  WHITE,
  brandForeground,
  contrastGrade,
  contrastRatio,
  normalizeHex,
} from "@/lib/color";
import { useT } from "@/i18n/client";
import { emptyActionState } from "@/lib/form-state";
import {
  removeInstitutionLogo,
  updateInstitutionTheme,
  uploadInstitutionLogo,
} from "@/lib/institution-actions";
import { cn } from "@/lib/utils";

const STOPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900] as const;

function ratioLabel(ratio: number, grade: string) {
  return `${ratio.toFixed(2)}:1 · ${grade}`;
}

export function BrandingCard({
  institutionName,
  brandColor,
  logoUrl,
  canManage,
}: {
  institutionName: string;
  brandColor: string;
  logoUrl: string | null;
  canManage: boolean;
}) {
  const t = useT();
  const [color, setColor] = React.useState(brandColor.toLowerCase());
  const [draft, setDraft] = React.useState(brandColor.toLowerCase());
  const [state, formAction, pending] = React.useActionState(
    updateInstitutionTheme,
    emptyActionState,
  );

  React.useEffect(() => {
    if (state.error) toast.error(state.error);
    else if (state.success) toast.success(state.success);
  }, [state]);

  function choose(next: string) {
    const normalized = normalizeHex(next);
    if (!normalized) return;
    setColor(normalized);
    setDraft(normalized);
  }

  const foreground = brandForeground(color);
  const whiteRatio = contrastRatio(color, WHITE);
  const inkRatio = contrastRatio(color, INK);
  const whiteGrade = contrastGrade(whiteRatio, true);
  const inkGrade = contrastGrade(inkRatio, true);
  const gradeLabel = (grade: string) =>
    grade === "Fail" ? t("Fail") : grade === "AA large" ? t("AA large") : grade;

  return (
    <Card className="gap-5 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-medium">{t("Brand & theme")}</h2>
          <p className="text-sm text-muted-foreground">
            {t(
              "The brand colour repaints the dashboard for {institution} — buttons, highlights and focus rings. Logo appears in the sidebar and on printed papers.",
              { institution: institutionName },
            )}
          </p>
        </div>
        {canManage ? (
          <div className="flex flex-wrap items-center gap-2">
            <ActionDialog
              trigger={
                <Button variant="outline" size="sm">
                  <Upload />
                  {logoUrl ? t("Replace logo") : t("Upload logo")}
                </Button>
              }
              title={t("Upload institution logo")}
              description={t(
                "PNG, JPEG, WebP or GIF, up to 2 MB. A square image works best.",
              )}
              action={uploadInstitutionLogo}
              submitLabel={t("Upload logo")}
            >
              <Field label={t("Logo image")} htmlFor="institution-logo">
                <Input
                  id="institution-logo"
                  name="logo"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  required
                  className="h-auto py-2"
                />
              </Field>
            </ActionDialog>
            {logoUrl ? (
              <ActionForm
                action={removeInstitutionLogo}
                confirm={t("Remove the institution logo?")}
                variant="ghost"
              >
                <Trash2 />
                {t("Remove")}
              </ActionForm>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="flex items-center gap-3 rounded-2xl bg-surface px-4 py-3">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={logoUrl}
            alt={t("{institution} logo", { institution: institutionName })}
            className="size-10 rounded-full bg-white object-cover"
          />
        ) : (
          <span className="grid size-10 place-items-center rounded-full bg-brand text-sm font-semibold text-brand-foreground">
            {institutionName.slice(0, 2).toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{institutionName}</p>
          <p className="text-xs text-muted-foreground">
            {logoUrl
              ? t("Current brand {colour}", {
                  colour: brandColor.toUpperCase(),
                })
              : t("Current brand {colour} · using the name mark", {
                  colour: brandColor.toUpperCase(),
                })}
          </p>
        </div>
      </div>

      <div
        className="tenant-theme flex flex-col gap-4"
        style={{ "--brand": color } as React.CSSProperties}
      >
        <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
          {STOPS.map((stop) => (
            <div key={stop} className="flex flex-col gap-1">
              <div
                className="h-10 rounded-lg border border-black/5"
                style={{ backgroundColor: `var(--brand-${stop})` }}
              />
              <span className="text-center text-[10px] text-muted-foreground">
                {stop}
              </span>
            </div>
          ))}
        </div>

        <div className="rounded-2xl bg-brand-50 p-4">
          <p className="text-xs font-medium tracking-wide text-brand-700 uppercase">
            {t("Preview")}
          </p>
          <p className="mt-1 text-sm">
            {t("নমুনা প্রশ্নপত্র · Sample question paper")}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-brand px-3 py-1 text-xs font-medium text-brand-foreground">
              {t("Primary action")}
            </span>
            <span className="rounded-full bg-brand-100 px-3 py-1 text-xs font-medium text-brand-800">
              {t("Subject chip")}
            </span>
            <span className="rounded-full border border-brand-300 px-3 py-1 text-xs font-medium text-brand-700">
              {t("Outlined#button")}
            </span>
          </div>
        </div>
      </div>

      {canManage ? (
        <form action={formAction} className="flex flex-col gap-4">
          <input type="hidden" name="brandColor" value={color} />
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">{t("Presets")}</span>
            <div
              role="group"
              aria-label={t("Theme presets")}
              className="flex flex-wrap gap-2"
            >
              {THEME_PRESETS.map((preset) => {
                const selected = preset.brand === color;
                return (
                  <button
                    key={preset.brand}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => choose(preset.brand)}
                    className={cn(
                      "flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition",
                      selected
                        ? "border-foreground/30 bg-surface-alt"
                        : "border-transparent bg-surface hover:bg-surface-alt/70",
                    )}
                  >
                    <span
                      className="size-3.5 rounded-full"
                      style={{ backgroundColor: preset.brand }}
                    />
                    {t.text(preset.name)}
                    {selected ? <Check className="size-3.5" /> : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-[auto_1fr]">
            <Field label={t("Custom colour")} htmlFor="brand-color-picker">
              <input
                id="brand-color-picker"
                type="color"
                value={color}
                onChange={(event) => choose(event.target.value)}
                className="h-11 w-16 cursor-pointer rounded-full border border-border bg-surface p-1"
              />
            </Field>
            <Field
              label={t("Hex value")}
              htmlFor="brand-color-hex"
              hint={t("Six-digit hex, for example #276500.")}
            >
              <Input
                id="brand-color-hex"
                value={draft}
                maxLength={7}
                spellCheck={false}
                onChange={(event) => {
                  const next = event.target.value;
                  setDraft(next);
                  const normalized = normalizeHex(next);
                  if (normalized) setColor(normalized);
                }}
                onBlur={() => {
                  if (!normalizeHex(draft)) setDraft(color);
                }}
              />
            </Field>
          </div>

          <dl className="grid gap-2 rounded-2xl bg-surface px-4 py-3 text-sm sm:grid-cols-2">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">
                {t("White text on brand")}
              </dt>
              <dd className="font-medium tabular-nums">
                {ratioLabel(whiteRatio, gradeLabel(whiteGrade))}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">
                {t("Ink text on brand")}
              </dt>
              <dd className="font-medium tabular-nums">
                {ratioLabel(inkRatio, gradeLabel(inkGrade))}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 sm:col-span-2">
              <dt className="text-muted-foreground">
                {t("Button text the app will use")}
              </dt>
              <dd className="flex items-center gap-2 font-medium">
                <span
                  className="inline-flex items-center rounded-full px-3 py-1 text-xs"
                  style={{ backgroundColor: color, color: foreground }}
                >
                  {foreground === WHITE ? t("White") : t("Ink")}
                </span>
                {contrastGrade(contrastRatio(color, foreground), true) ===
                "Fail" ? (
                  <span className="text-xs text-destructive">
                    {t("Low contrast — pick a darker or lighter shade.")}
                  </span>
                ) : null}
              </dd>
            </div>
          </dl>

          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : <Palette />}
              {pending ? t("Saving…") : t("Save brand colour")}
            </Button>
          </div>
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t("Only staff with settings permission can change the brand theme.")}
        </p>
      )}
    </Card>
  );
}
