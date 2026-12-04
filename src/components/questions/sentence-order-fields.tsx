"use client";

import * as React from "react";
import { Plus, Shuffle, Trash2 } from "lucide-react";
import { Field } from "@/components/master/form-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLocale, useT } from "@/i18n/client";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import {
  sentenceOrderInstruction,
  sentenceOrderLabel,
  sentenceOrderSequence,
} from "@/lib/paper-groups";
import {
  SENTENCE_ORDER_DEFAULT,
  SENTENCE_ORDER_MAX,
  SENTENCE_ORDER_MIN,
  type SentenceOrder,
} from "@/lib/questions";

type RowDraft = { text: string; pos: string };

function startRows(value: SentenceOrder | undefined): RowDraft[] {
  const rows = (value?.sentences ?? [])
    .slice(0, SENTENCE_ORDER_MAX)
    .map((text, index) => ({
      text,
      pos: String(value?.positions[index] ?? index + 1),
    }));
  return rows.length
    ? rows
    : Array.from({ length: SENTENCE_ORDER_DEFAULT }, (_, index) => ({
        text: "",
        pos: String(index + 1),
      }));
}

/**
 * The story-sentence ordering question. The author types the sentences in the
 * order the paper should print them and numbers each one's place in the story;
 * the answer key is the printed letters in story order.
 */
export function SentenceOrderFields({
  value,
  marksDefault = SENTENCE_ORDER_DEFAULT,
}: {
  value?: SentenceOrder;
  marksDefault?: number;
}) {
  const t = useT();
  const locale = useLocale();
  const [rows, setRows] = React.useState<RowDraft[]>(() => startRows(value));

  function changeText(index: number, text: string) {
    setRows((current) =>
      current.map((row, rowIndex) =>
        rowIndex === index ? { ...row, text } : row,
      ),
    );
  }

  function changePosition(index: number, pos: string) {
    setRows((current) =>
      current.map((row, rowIndex) =>
        rowIndex === index ? { ...row, pos } : row,
      ),
    );
  }

  function addRow() {
    if (rows.length >= SENTENCE_ORDER_MAX) return;
    setRows((current) => [
      ...current,
      { text: "", pos: String(current.length + 1) },
    ]);
  }

  function removeRow(index: number) {
    if (rows.length <= 1) return;
    setRows((current) => {
      const next = current.filter((_, rowIndex) => rowIndex !== index);
      // Renumber the remaining positions 1..n, keeping their story order.
      const ordered = [...next].sort(
        (a, b) => (Number.parseInt(a.pos, 10) || 0) - (Number.parseInt(b.pos, 10) || 0),
      );
      const positions = new Map(ordered.map((row, order) => [row, String(order + 1)]));
      return next.map((row) => ({ ...row, pos: positions.get(row) ?? row.pos }));
    });
  }

  function shuffleRows() {
    setRows((current) => {
      const next = [...current];
      for (let index = next.length - 1; index > 0; index -= 1) {
        const swap = Math.floor(Math.random() * (index + 1));
        [next[index], next[swap]] = [next[swap], next[index]];
      }
      return next;
    });
  }

  const filled = rows.filter((row) => row.text.trim());
  const positions = filled.map((row) => Number.parseInt(row.pos, 10));
  const validPositions =
    positions.length >= SENTENCE_ORDER_MIN &&
    positions.length <= SENTENCE_ORDER_MAX &&
    new Set(positions).size === positions.length &&
    positions.every(
      (position) =>
        Number.isInteger(position) && position >= 1 && position <= positions.length,
    );
  const identity =
    validPositions &&
    positions.every((position, index) => position === index + 1);
  const sequence = validPositions ? sentenceOrderSequence(positions) : [];
  const number = (count: number) =>
    locale === "bn" ? toBengaliDigits(count) : String(count);

  let hint: string;
  if (filled.length === 0) {
    hint = t("Add at least {count} sentences.", { count: number(SENTENCE_ORDER_MIN) });
  } else if (!validPositions) {
    hint = t("Give each sentence a different position from 1 to {count}.", {
      count: number(filled.length),
    });
  } else if (identity) {
    hint = t("Shuffle the printed order so the sentences are not already in story order.");
  } else {
    hint = t("Answer key: {sequence}", { sequence: sequence.join(" ") });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t("Instruction")}
          hint={t(
            "The paper adds the (a)–(h) labels and the mark line for this instruction.",
          )}
        >
          <p className="text-sm text-muted-foreground">
            {sentenceOrderInstruction(locale === "bn")}
          </p>
        </Field>
        <Field
          label={t("Marks")}
          hint={t("This question has no lettered parts, so it carries its own marks.")}
        >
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

      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium">{t("Sentences")}</span>
        <p className="text-xs text-muted-foreground">
          {t(
            "Write the sentences in the order the paper should print them. The number beside each sentence is its correct place in the story.",
          )}
        </p>
        <input type="hidden" name="so_present" value="1" />
        <input type="hidden" name="so_count" value={rows.length} />
        <div className="flex flex-col gap-1.5">
          {rows.map((row, index) => (
            <div key={index} className="flex items-start gap-2">
              <span className="mt-2 w-8 shrink-0 text-xs font-medium text-muted-foreground">
                {sentenceOrderLabel(index)}
              </span>
              <Input
                name={`so_sentence_${index}`}
                value={row.text}
                onChange={(event) => changeText(index, event.target.value)}
                aria-label={t("Sentence {number}", { number: number(index + 1) })}
                className="min-w-0 flex-1"
              />
              <Input
                type="number"
                name={`so_pos_${index}`}
                min={1}
                max={rows.length}
                value={row.pos}
                onChange={(event) => changePosition(index, event.target.value)}
                aria-label={t("Correct position of sentence {number}", {
                  number: number(index + 1),
                })}
                className="w-20 shrink-0"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => removeRow(index)}
                disabled={rows.length <= 1}
                aria-label={t("Remove sentence {number}", {
                  number: number(index + 1),
                })}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addRow}
            disabled={rows.length >= SENTENCE_ORDER_MAX}
          >
            <Plus />
            {t("Add sentence")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={shuffleRows}
            disabled={rows.length < 2}
          >
            <Shuffle />
            {t("Shuffle printed order")}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {t("{count} sentences in this question.", {
            count: number(filled.length),
          })}
          {" "}
          {hint}
        </p>
      </div>
    </div>
  );
}
