"use client";

import * as React from "react";
import type { QuestionLanguage } from "@prisma/client";
import { PaperGroupHeading } from "@/components/papers/paper-group-heading";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/i18n/client";
import type { PaperGroup, PaperPartAlign } from "@/lib/paper-groups";
import { cn } from "@/lib/utils";

export type PartSettings = {
  title: string;
  partBackground: boolean;
  partBold: boolean;
  partAlign: PaperPartAlign;
};

export function PartSettingsDialog({
  open,
  onOpenChange,
  group,
  language,
  voiceFallbackEnabled,
  onSave,
  onRemove,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  group: PaperGroup;
  language: QuestionLanguage;
  voiceFallbackEnabled: boolean;
  onSave: (settings: PartSettings) => void;
  onRemove: () => void;
}) {
  const t = useT();
  const [title, setTitle] = React.useState(group.title);
  const [background, setBackground] = React.useState(
    group.partBackground !== false,
  );
  const [bold, setBold] = React.useState(group.partBold !== false);
  const [align, setAlign] = React.useState<PaperPartAlign>(
    group.partAlign ?? "left",
  );

  const previewText = title.trim() || t("Part title");
  const alignClass =
    align === "center"
      ? "text-center"
      : align === "right"
        ? "text-right"
        : "text-left";

  function save() {
    onSave({
      title: title.trim().slice(0, 120),
      partBackground: background,
      partBold: bold,
      partAlign: align,
    });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("Part settings")}</DialogTitle>
          <DialogDescription>
            {t(
              "A heading between question groups, such as “Part B : Writing (30 Marks)”.",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">{t("Part title")}</span>
            <div className="rounded-xl border border-border bg-surface px-2 py-1.5">
              <PaperGroupHeading
                value={title}
                placeholder={t("Part title")}
                ariaLabel={t("Part title")}
                language={language}
                voiceFallbackEnabled={voiceFallbackEnabled}
                onChange={setTitle}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              {t("Prints as written, above the groups that follow.")}
            </p>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5">
            <Checkbox
              checked={background}
              onCheckedChange={(checked) => setBackground(checked === true)}
            />
            <span className="text-sm">{t("Show black background")}</span>
          </label>

          <label className="flex cursor-pointer items-center gap-2.5">
            <Checkbox
              checked={bold}
              onCheckedChange={(checked) => setBold(checked === true)}
            />
            <span className="text-sm">{t("Bold text")}</span>
          </label>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">
              {t("Text alignment")}
            </legend>
            {(
              [
                ["left", t("Left")],
                ["center", t("Center")],
                ["right", t("Right")],
              ] as const
            ).map(([value, label]) => (
              <label
                key={value}
                className="flex cursor-pointer items-center gap-2.5"
              >
                <input
                  type="radio"
                  name="part-align"
                  className="accent-brand"
                  checked={align === value}
                  onChange={() => setAlign(value)}
                />
                <span className="text-sm">{label}</span>
              </label>
            ))}
          </fieldset>

          <div className="rounded-2xl border border-border/60 bg-surface/40 p-3">
            <p className="text-xs font-medium text-muted-foreground">
              {t("Preview")}
            </p>
            <div
              className={cn(
                "mt-2 rounded-md border px-4 py-2.5 text-sm",
                bold ? "font-bold" : "font-normal",
                background
                  ? "border-neutral-900 bg-neutral-900 text-white"
                  : "border-border/60 bg-card text-foreground",
                alignClass,
              )}
            >
              {previewText}
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            onClick={onRemove}
            className="text-danger hover:text-danger"
          >
            {t("Remove part")}
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t("Cancel")}
            </Button>
            <Button onClick={save}>{t("Save settings")}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
