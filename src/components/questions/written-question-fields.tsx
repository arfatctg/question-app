"use client";

import * as React from "react";
import { Field } from "@/components/master/form-fields";
import { RichTextEditor } from "@/components/questions/rich-text-editor";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";
import { sanitizeRichHtml } from "@/lib/questions";

/**
 * One prompt with its own marks and an optional model answer — পত্র লিখন, রচনা,
 * শব্দার্থ and the other written types that have no lettered parts. It submits
 * part (a) and an empty stem, which is the payload shape the importer already
 * stores for these questions.
 */
export function WrittenQuestionFields({
  promptDefault = "",
  marksDefault = 1,
  answerDefault = "",
  voiceLanguage,
  voiceFallbackEnabled,
  imageUpload,
}: {
  promptDefault?: string;
  marksDefault?: number;
  answerDefault?: string;
  voiceLanguage?: "BN" | "EN" | "MIXED";
  voiceFallbackEnabled?: boolean;
  imageUpload?: (file: File) => Promise<string>;
}) {
  const t = useT();
  return (
    <div className="flex flex-col gap-4">
      <input type="hidden" name="stem" value="" />
      <Field
        label={t("Question text")}
        hint={t(
          "Write the prompt students will see, or dictate it with the microphone.",
        )}
      >
        <RichTextEditor
          name="part_a"
          defaultValue={sanitizeRichHtml(promptDefault)}
          placeholder={t("Write the question…")}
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
            name="part_a_marks"
            min={0.5}
            max={100}
            step={0.5}
            defaultValue={marksDefault}
          />
        </Field>
      </div>
      <details>
        <summary className="cursor-pointer text-xs font-medium text-brand">
          {t("Model answer (optional)")}
        </summary>
        <div className="mt-2">
          <RichTextEditor
            name="part_a_answer"
            defaultValue={sanitizeRichHtml(answerDefault)}
            placeholder={t("Answer for this question")}
            ariaLabel={t("Model answer (optional)")}
            minHeight={90}
            voiceLanguage={voiceLanguage}
            voiceFallbackEnabled={voiceFallbackEnabled}
            imageUpload={imageUpload}
          />
        </div>
      </details>
    </div>
  );
}
