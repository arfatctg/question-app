"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { Field } from "@/components/master/form-fields";
import { RichTextEditor } from "@/components/questions/rich-text-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";
import {
  CQ_PART_ALPHABET,
  MCQ_OPTION_KEYS,
  romanOptionKey,
  sanitizeRichHtml,
} from "@/lib/questions";
import { cn } from "@/lib/utils";

export type CqPartRow = {
  key: string;
  marks: number;
  kind: "text" | "mcq";
  correctIndex: number;
};

export type CqPartDefaults = {
  text: string;
  answer: string;
  options: string[];
  correctIndex: number;
};

const SELECT_CLASS =
  "h-10 w-full rounded-full border border-transparent bg-surface px-4 text-sm text-foreground outline-none transition focus-visible:border-border focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-50";

export function newCqPart(key: string): CqPartRow {
  return { key, marks: 1, kind: "text", correctIndex: -1 };
}

export function nextCqPartKey(parts: CqPartRow[]) {
  return (
    CQ_PART_ALPHABET.split("").find(
      (letter) => !parts.some((part) => part.key === letter),
    ) ?? null
  );
}

export function CqPartsEditor({
  parts,
  setParts,
  defaults,
  voiceLanguage,
  voiceFallbackEnabled,
  defaultMarks = 1,
  active = true,
  imageUpload,
}: {
  parts: CqPartRow[];
  setParts: React.Dispatch<React.SetStateAction<CqPartRow[]>>;
  defaults?: Map<string, CqPartDefaults>;
  voiceLanguage?: "BN" | "EN" | "MIXED";
  voiceFallbackEnabled?: boolean;
  defaultMarks?: number;
  /** Uploads one picture and resolves to the URL to insert. */
  imageUpload?: (file: File) => Promise<string>;
  /** False while the parent form is in MCQ mode, so the hidden part-less marks field is not submitted. */
  active?: boolean;
}) {
  const t = useT();
  function addPart() {
    const key = nextCqPartKey(parts);
    if (!key) return;
    setParts((current) => [...current, newCqPart(key)]);
  }

  function removePart(key: string) {
    setParts((current) => current.filter((part) => part.key !== key));
  }

  function updatePart(key: string, patch: Partial<CqPartRow>) {
    setParts((current) =>
      current.map((part) => (part.key === key ? { ...part, ...patch } : part)),
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {parts.map((part) => {
        const partDefaults = defaults?.get(part.key);
        const isMcq = part.kind === "mcq";

        return (
          <div
            key={part.key}
            className="rounded-3xl border border-border/60 p-3"
          >
            <div className="flex items-start gap-3">
              <span className="mt-3 flex size-8 shrink-0 items-center justify-center rounded-full bg-surface text-sm font-medium">
                ({part.key})
              </span>
              <div className="min-w-0 flex-1">
                <RichTextEditor
                  name={`part_${part.key}`}
                  defaultValue={sanitizeRichHtml(partDefaults?.text ?? "")}
                  placeholder={t("Part ({part})", { part: part.key })}
                  ariaLabel={t("Part {part}", { part: part.key })}
                  minHeight={90}
                  voiceLanguage={voiceLanguage}
                  voiceFallbackEnabled={voiceFallbackEnabled}
                  imageUpload={imageUpload}
                />
              </div>
              <div className="w-24 shrink-0">
                <Input
                  type="number"
                  name={`part_${part.key}_marks`}
                  aria-label={t("Marks for part {part}", { part: part.key })}
                  min={0.5}
                  max={100}
                  step={0.5}
                  value={part.marks}
                  onChange={(event) =>
                    updatePart(part.key, {
                      marks: Number.parseFloat(event.target.value) || 1,
                    })
                  }
                />
              </div>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-3 pl-11">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-muted-foreground">
                <input
                  type="checkbox"
                  checked={isMcq}
                  onChange={(event) =>
                    updatePart(part.key, {
                      kind: event.target.checked ? "mcq" : "text",
                    })
                  }
                  className="size-4"
                />
                {t("This part is an MCQ")}
              </label>
              {isMcq ? (
                <input
                  type="hidden"
                  name={`part_${part.key}_kind`}
                  value="mcq"
                />
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="ml-auto text-destructive hover:text-destructive"
                onClick={() => removePart(part.key)}
              >
                <Trash2 />
                {t("Remove")}
              </Button>
            </div>

            <div
              className={cn(
                "mt-3 flex flex-col gap-3 pl-11",
                isMcq ? "" : "hidden",
              )}
            >
              <div className="grid gap-2 sm:grid-cols-2">
                {MCQ_OPTION_KEYS.map((label, index) => (
                  <div key={label} className="flex items-start gap-2">
                    <span className="mt-2 text-xs font-medium text-muted-foreground">
                      ({romanOptionKey(index)})
                    </span>
                    <div className="min-w-0 flex-1">
                      <RichTextEditor
                        name={`part_${part.key}_option_${index}`}
                        defaultValue={sanitizeRichHtml(
                          partDefaults?.options[index] ?? "",
                        )}
                        placeholder={t("Option {letter}", {
                          letter: romanOptionKey(index),
                        })}
                        ariaLabel={t("Option {letter} of part {part}", {
                          letter: romanOptionKey(index),
                          part: part.key,
                        })}
                        minHeight={52}
                        voiceLanguage={voiceLanguage}
                        voiceFallbackEnabled={voiceFallbackEnabled}
                        imageUpload={imageUpload}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <Field label={t("Correct option")}>
                <select
                  name={`part_${part.key}_correctIndex`}
                  value={part.correctIndex}
                  onChange={(event) =>
                    updatePart(part.key, {
                      correctIndex: Number.parseInt(event.target.value, 10),
                    })
                  }
                  className={SELECT_CLASS}
                >
                  <option value={-1}>{t("No answer marked (optional)")}</option>
                  {MCQ_OPTION_KEYS.map((label, index) => (
                    <option key={label} value={index}>
                      {t("Option ({letter})", {
                        letter: romanOptionKey(index),
                      })}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <details
              className={cn("mt-3 pl-11", isMcq ? "hidden" : "")}
            >
              <summary className="cursor-pointer text-xs font-medium text-brand">
                {t("Model answer (optional)")}
              </summary>
              <div className="mt-2">
                <RichTextEditor
                  name={`part_${part.key}_answer`}
                  defaultValue={sanitizeRichHtml(partDefaults?.answer ?? "")}
                  placeholder={t("Answer for part ({part})", {
                    part: part.key,
                  })}
                  ariaLabel={t("Answer for part {part}", { part: part.key })}
                  minHeight={70}
                  voiceLanguage={voiceLanguage}
                  voiceFallbackEnabled={voiceFallbackEnabled}
                  imageUpload={imageUpload}
                />
              </div>
            </details>
          </div>
        );
      })}

      {parts.length === 0 && active ? (
        <Field
          label={t("Marks")}
          hint={t(
            "This question has no lettered parts, so it carries its own marks.",
          )}
        >
          <Input
            type="number"
            name="marks"
            min={0.5}
            max={100}
            step={0.5}
            defaultValue={defaultMarks}
          />
        </Field>
      ) : null}

      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={addPart}
          disabled={parts.length >= CQ_PART_ALPHABET.length}
        >
          <Plus />
          {t("Add part")}
        </Button>
      </div>
    </div>
  );
}
