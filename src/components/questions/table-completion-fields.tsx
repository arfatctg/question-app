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
  normalizeTableRow,
  sanitizeRichHtml,
  stripHtml,
  type TableCell,
  type TableCompletion,
} from "@/lib/questions";

type CellDraft = { text: string; gap: boolean; colSpan: number };
type RowSection = "top" | "body";

const DEFAULT_COLUMNS = 4;

function startColumns(columns: string[] | undefined) {
  return columns && columns.length >= 2
    ? columns.slice(0, TABLE_COMPLETION_MAX_COLUMNS)
    : Array.from({ length: DEFAULT_COLUMNS }, () => "");
}

function blankCell(): CellDraft {
  return { text: "", gap: false, colSpan: 1 };
}

function blankRow(width: number): CellDraft[] {
  return Array.from({ length: width }, () => blankCell());
}

function toDraftRow(row: TableCell[], width: number): CellDraft[] {
  return normalizeTableRow(row, width).map((cell) => ({
    text: cell.text,
    gap: cell.gap === true,
    colSpan: cell.colSpan ?? 1,
  }));
}

function normalizeDraftRow(row: CellDraft[], width: number): CellDraft[] {
  return toDraftRow(
    row.map((cell) => ({
      text: cell.text,
      ...(cell.gap ? { gap: true } : {}),
      ...(cell.colSpan > 1 ? { colSpan: cell.colSpan } : {}),
    })),
    width,
  );
}

function serializeRow(row: CellDraft[]): TableCell[] {
  return row.map((cell) => ({
    text: cell.text,
    ...(cell.gap ? { gap: true } : {}),
    ...(cell.colSpan > 1 ? { colSpan: cell.colSpan } : {}),
  }));
}

function startRows(rows: TableCell[][] | undefined, columnCount: number): CellDraft[][] {
  const normalized = (rows ?? [])
    .slice(0, TABLE_COMPLETION_MAX_ROWS)
    .map((row) => toDraftRow(row, columnCount));
  return normalized.length ? normalized : [blankRow(columnCount)];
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
  const [columns, setColumns] = React.useState<string[]>(() => startColumns(tableDefault?.columns));
  const [topRows, setTopRows] = React.useState<CellDraft[][]>(() => {
    const width = startColumns(tableDefault?.columns).length;
    return (tableDefault?.topRows ?? [])
      .slice(0, TABLE_COMPLETION_MAX_ROWS)
      .map((row) => toDraftRow(row, width));
  });
  const [rows, setRows] = React.useState<CellDraft[][]>(() =>
    startRows(tableDefault?.rows, startColumns(tableDefault?.columns).length),
  );
  const [answers] = React.useState<string[]>(() =>
    Array.from({ length: MAX_GAP_ANSWERS }, (_, index) => answerDefaults[index] ?? ""),
  );

  const width = columns.length;
  const gapCount = [...topRows, ...rows].reduce(
    (sum, row) => sum + row.filter((cell) => cell.gap).length,
    0,
  );
  const gapNumbers = new Map<string, number>();
  let nextGap = 0;
  for (const [section, list] of [
    ["top", topRows],
    ["body", rows],
  ] as const) {
    list.forEach((row, rowIndex) =>
      row.forEach((cell, cellIndex) => {
        if (!cell.gap) return;
        gapNumbers.set(`${section}-${rowIndex}-${cellIndex}`, nextGap);
        nextGap += 1;
      }),
    );
  }

  function changeColumn(index: number, value: string) {
    setColumns((current) =>
      current.map((column, columnIndex) => (columnIndex === index ? value : column)),
    );
  }

  function addColumn() {
    if (width >= TABLE_COMPLETION_MAX_COLUMNS) return;
    const nextWidth = width + 1;
    setColumns((current) => [...current, ""]);
    setRows((current) => current.map((row) => normalizeDraftRow([...row, blankCell()], nextWidth)));
    setTopRows((current) =>
      current.map((row) => normalizeDraftRow([...row, blankCell()], nextWidth)),
    );
  }

  function removeColumn(index: number) {
    if (width <= 2) return;
    const nextWidth = width - 1;
    const shrink = (row: CellDraft[]) => {
      let used = 0;
      const kept: CellDraft[] = [];
      for (const cell of row) {
        const span = Math.max(cell.colSpan, 1);
        const start = used;
        const end = used + span;
        used = end;
        if (index < start || index >= end) {
          kept.push(cell);
        } else if (span > 1) {
          kept.push({ ...cell, colSpan: span - 1 });
        }
      }
      return normalizeDraftRow(kept, nextWidth);
    };
    setColumns((current) => current.filter((_, columnIndex) => columnIndex !== index));
    setRows((current) => current.map(shrink));
    setTopRows((current) => current.map(shrink));
  }

  function addRow(section: RowSection) {
    if (section === "top") {
      if (topRows.length >= TABLE_COMPLETION_MAX_ROWS) return;
      setTopRows((current) => [...current, blankRow(width)]);
      return;
    }
    if (rows.length >= TABLE_COMPLETION_MAX_ROWS) return;
    setRows((current) => [...current, blankRow(width)]);
  }

  function removeRow(section: RowSection, index: number) {
    if (section === "top") {
      setTopRows((current) => current.filter((_, rowIndex) => rowIndex !== index));
      return;
    }
    if (rows.length <= 1) return;
    setRows((current) => current.filter((_, rowIndex) => rowIndex !== index));
  }

  function updateRow(
    section: RowSection,
    rowIndex: number,
    update: (row: CellDraft[]) => CellDraft[],
  ) {
    const apply = (current: CellDraft[][]) =>
      current.map((row, index) => (index === rowIndex ? update(row) : row));
    if (section === "top") setTopRows(apply);
    else setRows(apply);
  }

  function changeCell(section: RowSection, rowIndex: number, cellIndex: number, text: string) {
    updateRow(section, rowIndex, (row) =>
      row.map((cell, index) => (index === cellIndex ? { ...cell, text } : cell)),
    );
  }

  function toggleGap(section: RowSection, rowIndex: number, cellIndex: number, gap: boolean) {
    updateRow(section, rowIndex, (row) =>
      row.map((cell, index) => (index === cellIndex ? { ...cell, gap } : cell)),
    );
  }

  function changeSpan(section: RowSection, rowIndex: number, cellIndex: number, colSpan: number) {
    updateRow(section, rowIndex, (row) =>
      normalizeDraftRow(
        row.map((cell, index) => (index === cellIndex ? { ...cell, colSpan } : cell)),
        width,
      ),
    );
  }

  function renderRow(section: RowSection, row: CellDraft[], rowIndex: number) {
    let columnStart = 1;
    return (
      <div
        key={`${section}-${rowIndex}`}
        className="min-w-0 space-y-3 rounded-2xl border border-border bg-white p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-muted-foreground">
            {t("Row {number}", { number: rowIndex + 1 })}
          </span>
          <button
            type="button"
            onClick={() => removeRow(section, rowIndex)}
            disabled={section === "body" && rows.length <= 1}
            aria-label={t("Remove row {number}", {
              number: rowIndex + 1,
            })}
            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground transition hover:text-destructive disabled:opacity-40"
          >
            <Trash2 className="size-3.5" />
            {t("Remove row {number}", {
              number: rowIndex + 1,
            })}
          </button>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
          {row.map((cell, cellIndex) => {
            const span = Math.min(Math.max(cell.colSpan, 1), width - (columnStart - 1));
            const from = columnStart;
            const to = columnStart + span - 1;
            columnStart = to + 1;
            const remaining = width - (from - 1);
            const gapNumber =
              section === "top" || section === "body"
                ? gapNumbers.get(`${section}-${rowIndex}-${cellIndex}`)
                : undefined;
            const label =
              span > 1
                ? t("Cols {from}–{to}", { from, to })
                : stripHtml(columns[from - 1] ?? "") || t("Column {number}", { number: from });
            return (
              <div
                key={cellIndex}
                className={
                  cell.gap
                    ? "min-w-0 rounded-xl border border-brand/40 bg-brand/5 p-2.5"
                    : "min-w-0 rounded-xl border border-border/70 bg-surface/40 p-2.5"
                }
              >
                <div className="mb-1.5 flex items-center justify-between gap-1">
                  <span className="truncate text-[11px] font-semibold text-muted-foreground">
                    {label}
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-foreground">
                      {t("Span")}
                      <select
                        value={span}
                        onChange={(event) =>
                          changeSpan(section, rowIndex, cellIndex, Number(event.target.value))
                        }
                        aria-label={t("Span")}
                        className="h-6 rounded-md border border-border bg-white px-1 text-[11px] text-foreground"
                      >
                        {Array.from({ length: remaining }, (_, index) => index + 1).map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="inline-flex cursor-pointer select-none items-center gap-1 text-[11px] font-semibold text-foreground">
                      <input
                        type="checkbox"
                        checked={cell.gap}
                        onChange={(event) =>
                          toggleGap(section, rowIndex, cellIndex, event.target.checked)
                        }
                        className="size-3.5 rounded accent-brand"
                      />
                      {t("Gap")}
                    </label>
                  </div>
                </div>
                <Input
                  value={cell.text}
                  onChange={(event) => changeCell(section, rowIndex, cellIndex, event.target.value)}
                  placeholder={cell.gap ? `(${romanOptionKey(gapNumber ?? 0)})` : ""}
                  aria-label={t("Row {row}, column {column}", {
                    row: rowIndex + 1,
                    column: from,
                  })}
                  className="h-8 rounded-lg bg-white px-2.5 text-xs"
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const serialized = JSON.stringify({
    columns,
    topRows: topRows.map(serializeRow),
    rows: rows.map(serializeRow),
  });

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
              {t("Tick a cell to make it a gap; gaps are numbered (i), (ii), … in reading order.")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-brand/20 bg-brand/5 px-3 py-1 text-xs font-semibold text-brand">
              {gapCount === 0
                ? t("Mark at least one table cell as a gap.")
                : t("{count} gaps in this table.", {
                    count: gapCount,
                  })}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addColumn}
              disabled={width >= TABLE_COMPLETION_MAX_COLUMNS}
            >
              <Plus />
              {t("Add column")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => addRow("body")}
              disabled={rows.length >= TABLE_COMPLETION_MAX_ROWS}
            >
              <Plus />
              {t("Add row")}
            </Button>
          </div>
        </div>

        <input type="hidden" name="tc_json" value={serialized} />
        <input type="hidden" name="tc_col_count" value={width} />
        <input type="hidden" name="tc_row_count" value={rows.length} />

        <div className="min-w-0 space-y-2 rounded-2xl border border-dashed border-border bg-surface/40 p-3.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">{t("Rows above the header")}</p>
              <p className="text-xs text-muted-foreground">
                {t("Rows printed above the column headers, like a band across the table.")}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => addRow("top")}
              disabled={topRows.length >= TABLE_COMPLETION_MAX_ROWS}
            >
              <Plus />
              {t("Add band row")}
            </Button>
          </div>
          {topRows.length > 0 ? (
            <div className="flex min-w-0 flex-col gap-3">
              {topRows.map((row, rowIndex) => renderRow("top", row, rowIndex))}
            </div>
          ) : null}
        </div>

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
                  onChange={(event) => changeColumn(columnIndex, event.target.value)}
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
                  disabled={width <= 2}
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
          {rows.map((row, rowIndex) => renderRow("body", row, rowIndex))}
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
