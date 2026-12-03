"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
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
              c === columnIndex ? { text: gap ? "" : cell.text, gap } : cell,
            )
          : row,
      ),
    );
  }

  return (
    <div className="flex flex-col gap-4">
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

      <div className="grid gap-4 sm:grid-cols-2">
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

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-xs font-medium">{t("Table")}</span>
          <span className="text-xs text-muted-foreground">
            {t("Tick a cell to make it a gap; gaps are numbered (i), (ii), … in reading order.")}
          </span>
        </div>
        <input type="hidden" name="tc_col_count" value={columns.length} />
        <input type="hidden" name="tc_row_count" value={rows.length} />
        <div className="overflow-x-auto rounded-2xl border border-border/60 p-2">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                {columns.map((column, columnIndex) => (
                  <th key={columnIndex} className="min-w-32 border border-border/60 p-1">
                    <div className="flex items-center gap-1">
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
                        className="h-8"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeColumn(columnIndex)}
                        disabled={columns.length <= 2}
                        aria-label={t("Remove column {number}", {
                          number: columnIndex + 1,
                        })}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </th>
                ))}
                <th className="w-9">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={addColumn}
                    disabled={columns.length >= TABLE_COMPLETION_MAX_COLUMNS}
                    aria-label={t("Add column")}
                  >
                    <Plus />
                  </Button>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, columnIndex) => (
                    <td key={columnIndex} className="border border-border/60 p-1 align-top">
                      <div className="flex flex-col gap-1">
                        <Input
                          name={`tc_cell_${rowIndex}_${columnIndex}`}
                          value={cell.gap ? "" : cell.text}
                          onChange={(event) =>
                            changeCell(rowIndex, columnIndex, event.target.value)
                          }
                          disabled={cell.gap}
                          placeholder={
                            cell.gap
                              ? `(${romanOptionKey(gapIndex(rows, rowIndex, columnIndex))})`
                              : ""
                          }
                          aria-label={t("Row {row}, column {column}", {
                            row: rowIndex + 1,
                            column: columnIndex + 1,
                          })}
                          className="h-8"
                        />
                        <label className="flex cursor-pointer items-center gap-1 text-xs text-muted-foreground">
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
                            className="accent-brand"
                          />
                          {t("Gap")}
                        </label>
                      </div>
                    </td>
                  ))}
                  <td className="w-9 align-top">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeRow(rowIndex)}
                      disabled={rows.length <= 1}
                      aria-label={t("Remove row {number}", { number: rowIndex + 1 })}
                    >
                      <Trash2 />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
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
        <p className="text-xs text-muted-foreground">
          {gapCount === 0
            ? t("Mark at least one table cell as a gap.")
            : t("{count} gaps in this table.", { count: gapCount })}
        </p>
      </div>

      <details open={answers.some(Boolean)}>
        <summary className="cursor-pointer text-xs font-medium text-brand">
          {t("Answers (optional)")}
        </summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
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
              />
            </label>
          ))}
        </div>
      </details>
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
