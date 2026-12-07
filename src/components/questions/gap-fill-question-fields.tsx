"use client";

import * as React from "react";
import { Field } from "@/components/master/form-fields";
import { RichTextEditor } from "@/components/questions/rich-text-editor";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n/client";
import { GAP_FILL_COUNT, wordBoxCommaList } from "@/lib/group-kinds";
import { sanitizeRichHtml, stripHtml } from "@/lib/questions";

/**
 * The English 1st paper gap question: a boxed reference text, a paragraph with
 * (a)–(e) gaps, and one optional answer per gap. The 2nd paper's word-box type
 * prints ten gaps and puts the word bank in the box instead of a passage.
 */
export function GapFillQuestionFields({
  passageDefault = "",
  stemDefault = "",
  marksDefault = 5,
  answerDefaults = [],
  gapCount = GAP_FILL_COUNT,
  wordsBox = false,
  voiceLanguage,
  voiceFallbackEnabled,
  imageUpload,
}: {
  passageDefault?: string;
  stemDefault?: string;
  marksDefault?: number;
  answerDefaults?: string[];
  gapCount?: number;
  wordsBox?: boolean;
  voiceLanguage?: "BN" | "EN" | "MIXED";
  voiceFallbackEnabled?: boolean;
  imageUpload?: (file: File) => Promise<string>;
}) {
  const t = useT();
  return (
    <div className="flex flex-col gap-4">
      <Field
        label={wordsBox ? t("Words in the box") : t("Text in the box")}
        hint={
          wordsBox
            ? t("The words printed in a box above the paragraph, separated by commas.")
            : t("The reference text printed in a box above the paragraph.")
        }
      >
        {wordsBox ? (
          <Textarea
            name="passage"
            defaultValue={wordBoxCommaList(stripHtml(passageDefault))}
            placeholder={t("Write the words separated by commas…")}
            aria-label={t("Words in the box")}
            rows={2}
          />
        ) : (
          <RichTextEditor
            name="passage"
            defaultValue={sanitizeRichHtml(passageDefault)}
            placeholder={t("Write the reference text…")}
            ariaLabel={t("Text in the box")}
            minHeight={110}
            voiceLanguage={voiceLanguage}
            voiceFallbackEnabled={voiceFallbackEnabled}
            imageUpload={imageUpload}
          />
        )}
      </Field>
      <Field
        label={t("Question text")}
        hint={t("Write the paragraph and mark each gap as (a), (b), …")}
      >
        <RichTextEditor
          name="stem"
          defaultValue={sanitizeRichHtml(stemDefault)}
          placeholder={
            gapCount > GAP_FILL_COUNT
              ? t("Write the paragraph with (a)–(j) gaps…")
              : t("Write the paragraph with (a)–(e) gaps…")
          }
          ariaLabel={t("Question text")}
          minHeight={150}
          voiceLanguage={voiceLanguage}
          voiceFallbackEnabled={voiceFallbackEnabled}
          imageUpload={imageUpload}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("Marks")} hint={t("This question carries its own marks.")}>
          <Input
            type="number"
            name="marks"
            min={0.5}
            max={100}
            step={0.5}
            defaultValue={marksDefault}
          />
        </Field>
      </div>
      <details open={answerDefaults.some(Boolean)}>
        <summary className="cursor-pointer text-xs font-medium text-brand">
          {t("Answers (optional)")}
        </summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {Array.from({ length: gapCount }, (_, index) => {
            const key = String.fromCharCode(97 + index);
            return (
              <label key={key} className="flex items-center gap-2">
                <span className="w-6 shrink-0 text-sm font-medium text-muted-foreground">
                  ({key})
                </span>
                <Input
                  name={`gap_answer_${index}`}
                  defaultValue={answerDefaults[index] ?? ""}
                  placeholder={t("Answer for gap ({key})", { key })}
                  aria-label={t("Answer for gap ({key})", { key })}
                />
              </label>
            );
          })}
        </div>
      </details>
    </div>
  );
}
