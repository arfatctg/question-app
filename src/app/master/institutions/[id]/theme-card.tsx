"use client";

import { useState, type CSSProperties } from "react";
import { Palette } from "lucide-react";
import { ActionDialog } from "@/components/master/action-dialog";
import { Field } from "@/components/master/form-fields";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";
import { updateInstitutionTheme } from "@/lib/master-actions";

const STOPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900] as const;

export function ThemeCard({
  institutionId,
  institutionName,
  brandColor,
  logoUrl,
}: {
  institutionId: string;
  institutionName: string;
  brandColor: string;
  logoUrl: string | null;
}) {
  const t = useT();
  const [color, setColor] = useState(brandColor);
  const [logo, setLogo] = useState(logoUrl ?? "");
  const [logoBroken, setLogoBroken] = useState(false);

  return (
    <Card className="gap-5 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-medium">{t("Theme")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("The brand colour repaints the whole dashboard for {name} — buttons, tabs, highlights and focus rings.", { name: institutionName })}
          </p>
        </div>
        <ActionDialog
          trigger={
            <Button>
              <Palette />
              {t("Change theme")}
            </Button>
          }
          title={t("Theme for {name}", { name: institutionName })}
          description={t("Pick a colour and, optionally, a logo. The palette below updates as you choose.")}
          action={updateInstitutionTheme}
          submitLabel={t("Save theme")}
        >
          <input type="hidden" name="institutionId" value={institutionId} />
          <Field label={t("Brand colour")} htmlFor="theme-color" hint={color.toUpperCase()}>
            <input
              id="theme-color"
              name="brandColor"
              type="color"
              value={color}
              onChange={(event) => setColor(event.target.value)}
              className="h-12 w-full cursor-pointer rounded-full border border-border bg-surface p-1"
            />
          </Field>
          <Field label={t("Logo URL")} htmlFor="theme-logo" hint={t("Leave blank to use the name mark.")}>
            <Input
              id="theme-logo"
              name="logoUrl"
              value={logo}
              onChange={(event) => {
                setLogo(event.target.value);
                setLogoBroken(false);
              }}
              placeholder="https://…"
            />
          </Field>
        </ActionDialog>
      </div>

      <div
        className="tenant-theme flex flex-col gap-4"
        style={{ "--brand": color } as CSSProperties}
      >
        <div className="flex items-center gap-3 rounded-2xl bg-surface px-4 py-3">
          {logo && !logoBroken ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logo}
              alt=""
              className="size-10 rounded-xl bg-white object-contain p-1"
              onError={() => setLogoBroken(true)}
            />
          ) : (
            <span className="grid size-10 place-items-center rounded-xl bg-brand text-sm font-semibold text-brand-foreground">
              {institutionName.slice(0, 2).toUpperCase()}
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{institutionName}</p>
            <p className="text-xs text-muted-foreground">{color.toUpperCase()}</p>
          </div>
        </div>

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
            {t("In context")}
          </p>
          <p className="mt-1 text-sm">
            নমুনা প্রশ্নপত্র · Sample question paper
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-brand px-3 py-1 text-xs font-medium text-brand-foreground">
              {t("Primary action")}
            </span>
            <span className="rounded-full bg-brand-100 px-3 py-1 text-xs font-medium text-brand-800">
              {t("Subject chip")}
            </span>
            <span className="rounded-full border border-brand-300 px-3 py-1 text-xs font-medium text-brand-700">
              {t("Outlined")}
            </span>
          </div>
        </div>
      </div>
    </Card>
  );
}
