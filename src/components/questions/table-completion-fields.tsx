"use client";

import * as React from "react";
import { Plus, Trash2, X } from "lucide-react";
import { Field } from "@/components/master/form-fields";
import { RichTextEditor } from "@/components/questions/rich-text-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";
import { romanOptionKey } from "@/lib/questions";
import {
  TABLE_COMPLETION_MAX_COLUMNS,
  TABLE_COMPLETION_MAX_ROWS,
  MAX_GAP_ANSWERS,
  sanitizeRichHtml,
  stripHtml,
  type TableCompletion,
} from "@/lib/questions";

type CellDraft = { text: string; gap: boolean };

const DEFAULT_COLUMNS = 4;

function startColumns(columns: string[] | undefined) {
  return columns && columns.length >= 2
    ? columns.slice(0, TABLE_COMPLETION_MAX_COLUMNS)
    : Array.from({ length: DEFAULT_COLUMNS }, () => "");
}

function startRows(
  rows: { text: string; gap?: boolean }[][] | undefined,
  columnCount: number,
) {
  const source = rows && rows.length > 0 ? rows : [];
  const normalized = source
    .slice(0, TABLE_COMPLETION_MAX_ROWS)
    .map((row) =>
      Array.from({ length: columnCount }, (_, index) => {
        const cell = row[index];
        return { text: cell?.text ?? "", gap: Boolean(cell?.gap) };
      }),
    );
  return normalized.length
    ? normalized
    : [Array.from({ length: columnCount }, () => ({ text: "", gap: false }))];
}

/**
 * The English 1st paper table-completion question: a boxed passage, a ruled
 * table whose gap cells print (i)–(v), and one optional answer per gap.
 */
export function TableCompletionFields({
  passageDefault = "",
  captionDefault = "",
  tableDefault,
  marksDefault = 5,
  answerDefaults = [],
  voiceLanguage,
  voiceFallbackEnabled,
  imageUpload,
}: {
  passageDefault?: string;
  captionDefault?: string;
  tableDefault?: TableCompletion;
  marksDefault?: number;
  answerDefaults?: string[];
  voiceLanguage?: "BN" | "EN" | "MIXED";
  voiceFallbackEnabled?: boolean;
  imageUpload?: (file: File) => Promise<string>;
}) {
  const t = useT();
  const [columns, setColumns] = React.useState<string[]>(() =>
    startColumns(tableDefault?.columns),
  );
  const [rows, setRows] = React.useState<CellDraft[][]>(() =>
    startRows(tableDefault?.rows, startColumns(tableDefault?.columns).length),
  );
  const [answers] = React.useState<string[]>(() =>
    Array.from({ length: MAX_GAP_ANSWERS }, (_, index) => answerDefaults[index] ?? ""),
  );

  const gapCount = rows.reduce(
    (sum, row) => sum + row.filter((cell) => cell.gap).length,
    0,
  );

  function changeColumn(index: number, value: string) {
    setColumns((current) =>
      current.map((column, columnIndex) =>
        columnIndex === index ? value : column,
      ),
    );
  }

  function addColumn() {
    if (columns.length >= TABLE_COMPLETION_MAX_COLUMNS) return;
    setColumns((current) => [...current, ""]);
    setRows((current) => current.map((row) => [...row, { text: "", gap: false }]));
  }

  function removeColumn(index: number) {
    if (columns.length <= 2) return;
    setColumns((current) => current.filter((_, columnIndex) => columnIndex !== index));
    setRows((current) =>
      current.map((row) => row.filter((_, columnIndex) => columnIndex !== index)),
    );
  }

  function addRow() {
    if (rows.length >= TABLE_COMPLETION_MAX_ROWS) return;
    setRows((current) => [
      ...current,
      columns.map(() => ({ text: "", gap: false })),
    ]);
  }

  function removeRow(index: number) {
    if (rows.length <= 1) return;
    setRows((current) => current.filter((_, rowIndex) => rowIndex !== index));
  }

  function changeCell(rowIndex: number, columnIndex: number, text: string) {
    setRows((current) =>
      current.map((row, r) =>
        r === rowIndex
          ? row.map((cell, c) => (c === columnIndex ? { ...cell, text } : cell))
          : row,
      ),
    );
  }

  function toggleGap(rowIndex: number, columnIndex: number, gap: boolean) {
    setRows((current) =>
      current.map((row, r) =>
        r === rowIndex
          ? row.map((cell, c) =>
              c === columnIndex ? { ...cell, gap } : cell,
            )
          : row,
      ),
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Field
        label={t("Text in the box")}
        hint={t("The reference text printed in a box above the table.")}
      >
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
      </Field>

      <div className="grid min-w-0 gap-4 md:grid-cols-12">
        <div className="min-w-0 md:col-span-9">
          <Field
            label={t("Table caption")}
            hint={t(
              'Printed as "Read the passage on …". Leave empty to print a general instruction.',
            )}
          >
            <Input
              name="tc_caption"
              defaultValue={captionDefault}
              maxLength={200}
              placeholder={t("e.g. Neil A. Armstrong")}
            />
          </Field>
        </div>
        <div className="min-w-0 md:col-span-3">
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
      </div>

      <section className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-foreground">{t("Table")}</h3>
            <p className="text-xs text-muted-foreground">
              {t(
                "Tick a cell to make it a gap; gaps are numbered (i), (ii), … in reading order.",
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-brand/20 bg-brand/5 px-3 py-1 text-xs font-semibold text-brand">
              {gapCount === 0
                ? t("Mark at least one table cell as a gap.")
                : t("{count} gaps in this table.", { count: gapCount })}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addColumn}
              disabled={columns.length >= TABLE_COMPLETION_MAX_COLUMNS}
            >
              <Plus />
              {t("Add column")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addRow}
              disabled={rows.length >= TABLE_COMPLETION_MAX_ROWS}
            >
              <Plus />
              {t("Add row")}
            </Button>
          </div>
        </div>

        <input type="hidden" name="tc_col_count" value={columns.length} />
        <input type="hidden" name="tc_row_count" value={rows.length} />

        <div className="min-w-0 space-y-2 rounded-2xl border border-border bg-surface/60 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            {t("Columns and rows")}
          </p>
          <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
            {columns.map((column, columnIndex) => (
              <div
                key={columnIndex}
                className="flex min-w-0 items-center gap-1 rounded-xl border border-border bg-white px-2 py-1.5"
              >
                <Input
                  name={`tc_col_${columnIndex}`}
                  value={column}
                  onChange={(event) =>
                    changeColumn(columnIndex, event.target.value)
                  }
                  placeholder={t("Column {number}", {
                    number: columnIndex + 1,
                  })}
                  aria-label={t("Column {number}", {
                    number: columnIndex + 1,
                  })}
                  className="h-7 min-w-0 flex-1 rounded-none border-0 bg-transparent px-0 text-xs font-semibold shadow-none focus-visible:bg-transparent focus-visible:ring-0"
                />
                <button
                  type="button"
                  onClick={() => removeColumn(columnIndex)}
                  disabled={columns.length <= 2}
                  aria-label={t("Remove column {number}", {
                    number: columnIndex + 1,
                  })}
                  className="shrink-0 rounded-full p-1 text-muted-foreground transition hover:bg-surface hover:text-destructive disabled:opacity-40"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          {rows.map((row, rowIndex) => (
            <div
              key={rowIndex}
              className="min-w-0 space-y-3 rounded-2xl border border-border bg-white p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-muted-foreground">
                  {t("Row {number}", { number: rowIndex + 1 })}
                </span>
                <button
                  type="button"
                  onClick={() => removeRow(rowIndex)}
                  disabled={rows.length <= 1}
                  aria-label={t("Remove row {number}", {
                    number: rowIndex + 1,
                  })}
                  className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground transition hover:text-destructive disabled:opacity-40"
                >
                  <Trash2 className="size-3.5" />
                  {t("Remove row {number}", { number: rowIndex + 1 })}
                </button>
              </div>

              <div className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
                {row.map((cell, columnIndex) => (
                  <div
                    key={columnIndex}
                    className={
                      cell.gap
                        ? "min-w-0 rounded-xl border border-brand/40 bg-brand/5 p-2.5"
                        : "min-w-0 rounded-xl border border-border/70 bg-surface/40 p-2.5"
                    }
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-1">
                      <span className="truncate text-[11px] font-semibold text-muted-foreground">
                        {stripHtml(columns[columnIndex] ?? "") ||
                          t("Column {number}", { number: columnIndex + 1 })}
                      </span>
                      <label className="inline-flex shrink-0 cursor-pointer select-none items-center gap-1 text-[11px] font-semibold text-foreground">
                        <input
                          type="checkbox"
                          name={`tc_gap_${rowIndex}_${columnIndex}`}
                          checked={cell.gap}
                          onChange={(event) =>
                            toggleGap(
                              rowIndex,
                              columnIndex,
                              event.target.checked,
                            )
                          }
                          className="size-3.5 rounded accent-brand"
                        />
                        {t("Gap")}
                      </label>
                    </div>
                    <Input
                      name={`tc_cell_${rowIndex}_${columnIndex}`}
                      value={cell.text}
                      onChange={(event) =>
                        changeCell(rowIndex, columnIndex, event.target.value)
                      }
                      placeholder={
                        cell.gap
                          ? `(${romanOptionKey(gapIndex(rows, rowIndex, columnIndex))})`
                          : ""
                      }
                      aria-label={t("Row {row}, column {column}", {
                        row: rowIndex + 1,
                        column: columnIndex + 1,
                      })}
                      className="h-8 rounded-lg bg-white px-2.5 text-xs"
                    />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <details
          className="rounded-2xl border border-border bg-surface/40 px-4 py-3"
          open={answers.some(Boolean)}
        >
          <summary className="cursor-pointer select-none text-sm font-semibold text-foreground">
            {t("Answers (optional)")}
          </summary>
          <div className="mt-3 grid gap-2 border-t border-border/70 pt-3 sm:grid-cols-2">
            {Array.from({ length: Math.max(gapCount, 1) }, (_, index) => (
              <label key={index} className="flex items-center gap-2">
                <span className="w-8 shrink-0 text-sm font-medium text-muted-foreground">
                  ({romanOptionKey(index)})
                </span>
                <Input
                  name={`gap_answer_${index}`}
                  defaultValue={answers[index] ?? ""}
                  placeholder={t("Answer for gap ({key})", {
                    key: romanOptionKey(index),
                  })}
                  aria-label={t("Answer for gap ({key})", {
                    key: romanOptionKey(index),
                  })}
                  className="h-9 flex-1 text-xs"
                />
              </label>
            ))}
          </div>
        </details>
      </section>
    </div>
  );
}

/** Gap number (row-major) of one cell, so its placeholder reads (ii), (v) … */
function gapIndex(rows: CellDraft[][], rowIndex: number, columnIndex: number) {
  let seen = 0;
  for (let r = 0; r <= rowIndex; r += 1) {
    const row = rows[r] ?? [];
    for (let c = 0; c < row.length; c += 1) {
      if (r === rowIndex && c === columnIndex) return seen;
      if (row[c]?.gap) seen += 1;
    }
  }
  return seen;
}
