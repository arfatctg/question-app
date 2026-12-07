"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { Field } from "@/components/master/form-fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLocale, useT } from "@/i18n/client";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import {
  matchingColumnHeadings,
  matchingColumnSentence,
  matchingColumnsInstruction,
  partsOfSentencesInstruction,
} from "@/lib/paper-groups";
import {
  MATCHING_COLUMNS_DEFAULT_COLUMNS,
  MATCHING_COLUMNS_DEFAULT_ROWS,
  MATCHING_COLUMNS_MAX_COLUMNS,
  MATCHING_COLUMNS_MAX_ROWS,
  MATCHING_COLUMNS_MIN_COLUMNS,
} from "@/lib/questions";

type RowDraft = string[];

function startColumns(rows: string[][] | undefined) {
  const widest = (rows ?? []).reduce(
    (max, row) => Math.max(max, row?.length ?? 0),
    0,
  );
  const source = widest || MATCHING_COLUMNS_DEFAULT_COLUMNS;
  return Math.min(
    Math.max(source, MATCHING_COLUMNS_MIN_COLUMNS),
    MATCHING_COLUMNS_MAX_COLUMNS,
  );
}

function startRows(rows: string[][] | undefined, columnCount: number) {
  const source = (rows ?? [])
    .slice(0, MATCHING_COLUMNS_MAX_ROWS)
    .map((row) =>
      Array.from({ length: columnCount }, (_, index) => row[index] ?? ""),
    );
  return source.length
    ? source
    : Array.from({ length: MATCHING_COLUMNS_DEFAULT_ROWS }, () =>
        Array.from({ length: columnCount }, () => ""),
      );
}

/**
 * The columns matching question. Each row holds the true parts of one sentence;
 * the paper shuffles every column after the first and prints the row order as
 * the answer key.
 */
export function MatchingColumnsFields({
  rowsDefault,
  marksDefault = 5,
  partsOfSentences = false,
}: {
  rowsDefault?: string[][];
  marksDefault?: number;
  /** Parts of sentences prints unequal columns; complete rows are the answers. */
  partsOfSentences?: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const [columnCount, setColumnCount] = React.useState(() =>
    startColumns(rowsDefault),
  );
  const [rows, setRows] = React.useState<RowDraft[]>(() =>
    startRows(rowsDefault, startColumns(rowsDefault)),
  );

  const headings = matchingColumnHeadings(locale === "bn", columnCount);

  function changeCell(rowIndex: number, columnIndex: number, value: string) {
    setRows((current) =>
      current.map((row, r) =>
        r === rowIndex
          ? row.map((cell, c) => (c === columnIndex ? value : cell))
          : row,
      ),
    );
  }

  function addColumn() {
    if (columnCount >= MATCHING_COLUMNS_MAX_COLUMNS) return;
    setColumnCount((current) => current + 1);
    setRows((current) => current.map((row) => [...row, ""]));
  }

  function removeColumn(index: number) {
    if (columnCount <= MATCHING_COLUMNS_MIN_COLUMNS) return;
    setColumnCount((current) => current - 1);
    setRows((current) =>
      current.map((row) => row.filter((_, cellIndex) => cellIndex !== index)),
    );
  }

  function addRow() {
    if (rows.length >= MATCHING_COLUMNS_MAX_ROWS) return;
    setRows((current) => [
      ...current,
      Array.from({ length: columnCount }, () => ""),
    ]);
  }

  function removeRow(index: number) {
    if (rows.length <= 1) return;
    setRows((current) => current.filter((_, rowIndex) => rowIndex !== index));
  }

  const filledRows = rows.filter((row) => row.some((cell) => cell.trim()));
  const completeRows = partsOfSentences
    ? rows.filter((row) => row.every((cell) => cell.trim()))
    : filledRows;
  const answerCount = partsOfSentences ? completeRows.length : filledRows.length;
  const firstSentence = completeRows.length
    ? matchingColumnSentence(completeRows[0])
    : "";

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t("Instruction")}
          hint={t(
            partsOfSentences
              ? "The paper adds the column headings, the part labels and this sentence."
              : "The paper adds the column headings, the (a)–(e) and (i)–(v) labels and this sentence.",
          )}
        >
          <p className="text-sm text-muted-foreground">
            {partsOfSentences
              ? partsOfSentencesInstruction(
                  answerCount || MATCHING_COLUMNS_DEFAULT_ROWS,
                  locale === "bn",
                )
              : matchingColumnsInstruction(
                  filledRows.length || MATCHING_COLUMNS_DEFAULT_ROWS,
                  columnCount,
                  locale === "bn",
                )}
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
        <span className="text-xs font-medium">{t("Matching table")}</span>
        <p className="text-xs text-muted-foreground">
          {t(
            partsOfSentences
              ? "Write each complete sentence across its row. A part with no sentence of its own goes in a row on its own, leaving the other columns blank."
              : "Write each complete sentence across its row: the first part in the first column and the remaining parts in the following columns, in order.",
          )}
        </p>
        <input type="hidden" name="mc_present" value="1" />
        <input type="hidden" name="mc_col_count" value={columnCount} />
        <input type="hidden" name="mc_row_count" value={rows.length} />
        <div className="overflow-x-auto rounded-2xl border border-border/60 p-2">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                {headings.map((heading, columnIndex) => (
                  <th
                    key={columnIndex}
                    className="border border-border/60 p-1 text-start text-xs font-semibold"
                  >
                    <div className="flex items-center gap-1">
                      <span className="min-w-0 flex-1 px-1">{heading}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeColumn(columnIndex)}
                        disabled={columnCount <= MATCHING_COLUMNS_MIN_COLUMNS}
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
                    disabled={columnCount >= MATCHING_COLUMNS_MAX_COLUMNS}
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
                    <td
                      key={columnIndex}
                      className="border border-border/60 p-1 align-top"
                    >
                      <Input
                        name={`mc_cell_${rowIndex}_${columnIndex}`}
                        value={cell}
                        onChange={(event) =>
                          changeCell(rowIndex, columnIndex, event.target.value)
                        }
                        aria-label={t("Row {row}, column {column}", {
                          row: rowIndex + 1,
                          column: headings[columnIndex],
                        })}
                        className="h-8"
                      />
                    </td>
                  ))}
                  <td className="w-9 align-top">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeRow(rowIndex)}
                      disabled={rows.length <= 1}
                      aria-label={t("Remove row {number}", {
                        number: rowIndex + 1,
                      })}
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
            disabled={rows.length >= MATCHING_COLUMNS_MAX_ROWS}
          >
            <Plus />
            {t("Add row")}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {answerCount === 0
            ? t("Add at least one row to the matching table.")
            : t("{count} complete sentences in this question.", {
                count:
                  locale === "bn"
                    ? toBengaliDigits(answerCount)
                    : answerCount,
              })}
        </p>
        {firstSentence ? (
          <p className="text-xs text-muted-foreground">
            {t("Answer key, row 1: {sentence}", { sentence: firstSentence })}
          </p>
        ) : null}
      </div>
    </div>
  );
}
