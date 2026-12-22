"use client";

import * as React from "react";
import { ListPlus, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RichTextEditor } from "@/components/questions/rich-text-editor";
import { useT } from "@/i18n/client";
import {
  formatStimulusInstruction,
  MCQ_OPTION_KEYS,
  type QuestionLanguageValue,
  type StimulusMcqItem,
} from "@/lib/questions";

const ROMAN_LABELS = ["i", "ii", "iii", "iv", "v", "vi"] as const;

export type StimulusMcqRow = StimulusMcqItem & {
  _uid: string;
};

export function createBlankStimulusMcqRow(uid: string): StimulusMcqRow {
  return {
    _uid: uid,
    stem: "",
    options: ["", "", "", ""],
    correctIndex: 0,
    explanation: "",
  };
}

export function toStimulusMcqRows(
  items?: readonly StimulusMcqItem[] | undefined,
): StimulusMcqRow[] {
  if (!items || items.length === 0) {
    return [createBlankStimulusMcqRow("s-0"), createBlankStimulusMcqRow("s-1")];
  }
  return items.map((item, idx) => ({
    ...item,
    _uid: `s-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    options: [0, 1, 2, 3].map((i) => item.options?.[i] ?? ""),
    correctIndex: Number.isInteger(item.correctIndex) ? item.correctIndex : 0,
  }));
}

export function fromStimulusMcqRows(
  rows: readonly StimulusMcqRow[],
): StimulusMcqItem[] {
  return rows.map((row) => ({
    stem: row.stem,
    ...(row.statements && row.statements.length > 0
      ? { statements: row.statements }
      : {}),
    ...(row.statementPrompt?.trim()
      ? { statementPrompt: row.statementPrompt.trim() }
      : {}),
    options: [0, 1, 2, 3].map((i) => row.options?.[i] ?? ""),
    correctIndex: row.correctIndex,
    ...(row.explanation?.trim() ? { explanation: row.explanation.trim() } : {}),
  }));
}

export function StimulusMcqEditor({
  rows,
  onChange,
  language,
  voiceFallbackEnabled = false,
  imageUpload,
  instruction,
  emitHiddenInput = true,
}: {
  rows: StimulusMcqRow[];
  onChange: (next: StimulusMcqRow[]) => void;
  language: QuestionLanguageValue;
  voiceFallbackEnabled?: boolean;
  imageUpload?: (file: File) => Promise<string>;
  instruction?: string;
  emitHiddenInput?: boolean;
}) {
  const t = useT();
  const seqRef = React.useRef(rows.length + 10);
  const bengali = language !== "EN";

  const staticPreview = formatStimulusInstruction(
    1,
    rows.length,
    bengali,
    instruction,
  );

  const updateRow = (uid: string, patch: Partial<StimulusMcqRow>) => {
    onChange(rows.map((r) => (r._uid === uid ? { ...r, ...patch } : r)));
  };

  const toggleStatements = (row: StimulusMcqRow) => {
    if (row.statements && row.statements.length > 0) {
      updateRow(row._uid, { statements: undefined, statementPrompt: undefined });
    } else {
      updateRow(row._uid, {
        statements: ["", "", ""],
        statementPrompt: bengali
          ? "নিচের কোনটি সঠিক?"
          : "Which of the following is correct?",
      });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {emitHiddenInput ? (
        <input
          type="hidden"
          name="stimulusMcqsJson"
          value={JSON.stringify(fromStimulusMcqRows(rows))}
        />
      ) : null}
      {emitHiddenInput && instruction ? (
        <input type="hidden" name="stimulusInstruction" value={instruction} />
      ) : null}

      {/* Non-editable static instruction preview */}
      <div className="rounded-xl border border-border/70 bg-surface/60 px-3.5 py-2.5">
        <p className="font-bengali text-sm font-semibold text-foreground">
          {staticPreview}
        </p>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          {t(
            "Static instruction — question numbers update automatically in Question Builder. Editable only from Question Builder group settings.",
          )}
        </p>
      </div>

      {rows.map((row, idx) => {
        const hasStatements = Boolean(row.statements && row.statements.length > 0);
        return (
          <div
            key={row._uid}
            className="flex flex-col gap-3 rounded-2xl border border-border bg-white p-4 shadow-2xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-foreground">
                {t("Question {number}", { number: idx + 1 })}
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant={hasStatements ? "secondary" : "outline"}
                  size="sm"
                  onClick={() => toggleStatements(row)}
                >
                  <ListPlus className="size-3.5" />
                  {hasStatements
                    ? t("Remove child statements")
                    : t("Add child statements (i, ii, iii)")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={rows.length <= 1}
                  onClick={() =>
                    onChange(rows.filter((r) => r._uid !== row._uid))
                  }
                  aria-label={t("Remove question")}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>

            <div>
              <RichTextEditor
                name={`stimulus_q_${row._uid}_stem`}
                defaultValue={row.stem}
                onChange={(html) => updateRow(row._uid, { stem: html })}
                placeholder={t("Write the MCQ question stem…")}
                ariaLabel={t("Question {number}", { number: idx + 1 })}
                minHeight={76}
                voiceLanguage={language}
                voiceFallbackEnabled={voiceFallbackEnabled}
                imageUpload={imageUpload}
              />
            </div>

            {hasStatements ? (
              <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-surface/40 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t("Child statements (i, ii, iii)")}
                  </span>
                  {(row.statements?.length ?? 0) < ROMAN_LABELS.length ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        updateRow(row._uid, {
                          statements: [...(row.statements ?? []), ""],
                        })
                      }
                    >
                      <Plus className="size-3.5" />
                      {t("Add statement")}
                    </Button>
                  ) : null}
                </div>
                {(row.statements ?? []).map((st, sIdx) => (
                  <div key={sIdx} className="flex items-center gap-2">
                    <span className="w-6 shrink-0 text-right text-xs font-semibold text-muted-foreground">
                      {ROMAN_LABELS[sIdx] ?? sIdx + 1}.
                    </span>
                    <Input
                      value={st}
                      onChange={(e) => {
                        const next = [...(row.statements ?? [])];
                        next[sIdx] = e.target.value;
                        updateRow(row._uid, { statements: next });
                      }}
                      placeholder={`${ROMAN_LABELS[sIdx] ?? sIdx + 1}.`}
                      className="h-9 flex-1 bg-white font-bengali"
                    />
                    {(row.statements?.length ?? 0) > 1 ? (
                      <button
                        type="button"
                        onClick={() => {
                          const next = (row.statements ?? []).filter(
                            (_, i) => i !== sIdx,
                          );
                          updateRow(row._uid, { statements: next });
                        }}
                        className="rounded p-1 text-muted-foreground hover:bg-surface hover:text-foreground"
                        aria-label={t("Remove")}
                      >
                        <X className="size-3.5" />
                      </button>
                    ) : null}
                  </div>
                ))}
                <Input
                  value={row.statementPrompt ?? ""}
                  onChange={(e) =>
                    updateRow(row._uid, { statementPrompt: e.target.value })
                  }
                  placeholder={
                    bengali
                      ? "নিচের কোনটি সঠিক?"
                      : "Which of the following is correct?"
                  }
                  className="mt-1 h-9 bg-white font-bengali text-sm font-medium"
                />
              </div>
            ) : null}

            <div className="grid gap-2.5 sm:grid-cols-2">
              {MCQ_OPTION_KEYS.map((letter, optIdx) => (
                <div key={letter} className="flex items-start gap-2">
                  <span className="mt-2.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-surface text-xs font-semibold">
                    {letter}
                  </span>
                  <div className="min-w-0 flex-1">
                    <RichTextEditor
                      name={`stimulus_q_${row._uid}_opt_${optIdx}`}
                      defaultValue={row.options[optIdx] ?? ""}
                      onChange={(html) => {
                        const nextOpts = [...row.options];
                        nextOpts[optIdx] = html;
                        updateRow(row._uid, { options: nextOpts });
                      }}
                      placeholder={t("Option {letter}", { letter })}
                      ariaLabel={t("Option {letter}", { letter })}
                      minHeight={52}
                      voiceLanguage={language}
                      voiceFallbackEnabled={voiceFallbackEnabled}
                      imageUpload={imageUpload}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium text-muted-foreground">
                  {t("Correct answer")}
                </span>
                <select
                  value={row.correctIndex}
                  onChange={(e) =>
                    updateRow(row._uid, {
                      correctIndex: Number.parseInt(e.target.value, 10),
                    })
                  }
                  className="h-9 rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
                >
                  <option value={-1}>{t("Not marked")}</option>
                  {MCQ_OPTION_KEYS.map((letter, optIdx) => (
                    <option key={letter} value={optIdx}>
                      {letter}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium text-muted-foreground">
                  {t("Explanation (optional)")}
                </span>
                <Input
                  value={row.explanation ?? ""}
                  onChange={(e) =>
                    updateRow(row._uid, { explanation: e.target.value })
                  }
                  placeholder={t("Why this option is right")}
                  className="h-9 bg-surface font-bengali"
                />
              </label>
            </div>
          </div>
        );
      })}

      <div>
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            onChange([
              ...rows,
              createBlankStimulusMcqRow(`s-${seqRef.current++}`),
            ])
          }
        >
          <Plus className="size-4" />
          {t("Add another question")}
        </Button>
      </div>
    </div>
  );
}
