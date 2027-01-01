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
  groupMarksFormula,
  groupMetaLine,
  groupPickNote,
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
  const [hideMarks, setHideMarks] = React.useState(group.hideMarks);
  const [resetNumbering, setResetNumbering] = React.useState(
    group.resetNumbering === true,
  );
  const [display, setDisplay] = React.useState<"list" | "grouped" | "inline">(
    group.display,
  );

  const parsed = Number.parseInt(choose, 10);
  const nextChoose =
    Number.isFinite(parsed) && parsed >= 1 && parsed < count ? parsed : null;

  const preview: PaperGroup = {
    ...group,
    choose: nextChoose,
    instruction: instruction.trim(),
    hideTitle,
    hideMarks,
    display,
  };
  const heading = groupHeading(group, bengali);
  const pick = hideTitle ? "" : groupPickNote(preview, bengali, format);
  const previewHeading = pick ? `${heading} ${pick}` : heading;
  const note = hideTitle
    ? groupMetaLine(preview, bengali, format)
    : instruction.trim();
  const marks = groupEffectiveMarks(preview);
  const formula = groupMarksFormula(preview, format);

  function save() {
    onSave({
      choose: nextChoose,
      instruction: instruction.trim().slice(0, 400),
      hideTitle,
      hideMarks,
      resetNumbering,
      display,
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

          <label className="flex cursor-pointer items-center gap-2.5">
            <Checkbox
              checked={hideMarks}
              onCheckedChange={(checked) => setHideMarks(checked === true)}
            />
            <span className="text-sm">
              {t("Hide the marks on individual questions")}
            </span>
          </label>

          <label className="flex cursor-pointer items-center gap-2.5">
            <Checkbox
              checked={resetNumbering}
              onCheckedChange={(checked) => setResetNumbering(checked === true)}
            />
            <span className="text-sm">
              {t("Start numbering from 1 (own numbering for this group)")}
            </span>
          </label>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">
              {t("How the group is numbered")}
            </legend>
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="radio"
                name="group-display"
                className="mt-1 accent-brand"
                checked={display === "list"}
                onChange={() => setDisplay("list")}
              />
              <span className="text-sm">
                {t("Number each question separately")}
                <span className="block text-xs text-muted-foreground">
                  {t("The group title prints above the questions.")}
                </span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="radio"
                name="group-display"
                className="mt-1 accent-brand"
                checked={display === "grouped"}
                onChange={() => setDisplay("grouped")}
              />
              <span className="text-sm">
                {t("One number for the whole group")}
                <span className="block text-xs text-muted-foreground">
                  {t("The title becomes the main question; questions print as (a), (b) … with one marks total.")}
                </span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="radio"
                name="group-display"
                className="mt-1 accent-brand"
                checked={display === "inline"}
                onChange={() => setDisplay("inline")}
              />
              <span className="text-sm">
                {t("Inline (comma-separated under one number)")}
                <span className="block text-xs text-muted-foreground">
                  {t("The title becomes the main question; items print inline separated by commas with one marks total.")}
                </span>
              </span>
            </label>
          </fieldset>

          <div className="rounded-2xl border border-border/60 bg-surface/40 p-3">
            <p className="text-xs font-medium text-muted-foreground">
              {t("Group title and marks")}
            </p>
            <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-sm font-semibold">
              {display === "grouped" || display === "inline" ? (
                <span className="tabular-nums">1.</span>
              ) : null}
              <span>
                {hideTitle ? t("Title hidden") : previewHeading}
              </span>
              <span className="ml-auto font-normal text-muted-foreground tabular-nums">
                {display === "grouped" || display === "inline"
                  ? formula
                  : `${format(marks)} ${t("marks")}`}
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
