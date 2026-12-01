"use client";

import * as React from "react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLocale, useT } from "@/i18n/client";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import {
  groupEffectiveMarks,
  groupHeading,
  groupMetaLine,
  type PaperGroup,
} from "@/lib/paper-groups";
import type { PaperSectionSettings } from "@/lib/paper-types";

export function GroupSettingsDialog({
  open,
  onOpenChange,
  group,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  group: PaperGroup;
  onSave: (settings: PaperSectionSettings) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const bengali = locale === "bn";
  const format = (value: number) => (bengali ? toBengaliDigits(value) : String(value));
  const count = group.items.length;

  const [choose, setChoose] = React.useState(
    group.choose != null ? String(group.choose) : "",
  );
  const [instruction, setInstruction] = React.useState(group.instruction);
  const [hideTitle, setHideTitle] = React.useState(group.hideTitle);

  const parsed = Number.parseInt(choose, 10);
  const nextChoose =
    Number.isFinite(parsed) && parsed >= 1 && parsed < count ? parsed : null;

  const preview: PaperGroup = {
    ...group,
    choose: nextChoose,
    instruction: instruction.trim(),
    hideTitle,
  };
  const note = groupMetaLine(preview, bengali, format);
  const marks = groupEffectiveMarks(preview);

  function save() {
    onSave({
      choose: nextChoose,
      instruction: instruction.trim().slice(0, 400),
      hideTitle,
    });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("Group settings")}</DialogTitle>
          <DialogDescription>
            {groupHeading(group, bengali)} ·{" "}
            {t.plural(count, { one: "{count} question", other: "{count} questions" })}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="group-choose">{t("Answer any")}</Label>
            <Input
              id="group-choose"
              type="number"
              inputMode="numeric"
              min={1}
              max={count || 1}
              value={choose}
              onChange={(event) => setChoose(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {t("Leave empty to answer all questions.")}
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="group-instruction">{t("Instruction")}</Label>
            <Input
              id="group-instruction"
              maxLength={400}
              value={instruction}
              onChange={(event) => setInstruction(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {t("Prints under the group title.")}
            </p>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5">
            <Checkbox
              checked={hideTitle}
              onCheckedChange={(checked) => setHideTitle(checked === true)}
            />
            <span className="text-sm">
              {t("Hide group title on preview and print")}
            </span>
          </label>

          <div className="rounded-2xl border border-border/60 bg-surface/40 p-3">
            <p className="text-xs font-medium text-muted-foreground">
              {t("Group title and marks")}
            </p>
            <p className="mt-1 text-sm font-semibold">
              {hideTitle ? t("Title hidden") : groupHeading(group, bengali)}
              <span className="ml-2 font-normal text-muted-foreground tabular-nums">
                {format(marks)} {t("marks")}
              </span>
            </p>
            {note ? (
              <p className="mt-1 text-xs text-muted-foreground">{note}</p>
            ) : null}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </Button>
          <Button onClick={save}>{t("Save settings")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
