"use client";

import { Badge } from "@/components/ui/badge";
import { useT } from "@/i18n/client";
import {
  GAP_FILL_WORDS_COUNT,
  groupItemLabel,
  groupKindDef,
  isWordBoxKey,
  matchingRightLabel,
  PARTS_OF_SENTENCES_KEY,
  sectionAnswerCount,
  sectionInstruction,
  sectionMarks,
  stableShuffle,
  wordBoxEntries,
  type GroupPayload,
} from "@/lib/group-kinds";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import {
  gapFillInstruction,
  gapFillMarksFormula,
  isGapFillGroup,
  isPunctuationGroup,
  matchingColumnHeadings,
  matchingColumnLabel,
  matchingColumnOrder,
  matchingColumnSentence,
  matchingColumnsInstruction,
  matchingCompleteRows,
  partsOfSentencesColumns,
  partsOfSentencesInstruction,
  sentenceOrderAnswer,
  sentenceOrderInstruction,
  sentenceOrderLabel,
  splitGapCellText,
  tableCompletionInstruction,
} from "@/lib/paper-groups";
import {
  cqPartKey,
  cqPartLabel,
  formatStimulusInstruction,
  groupRichImages,
  isCqPayload,
  isGroupPayload,
  isMcqPayload,
  isStimulusMcqPayload,
  MCQ_OPTION_KEYS,
  romanOptionKey,
  sanitizeRichHtml,
  stripHtml,
  type CqPart,
  type QuestionLanguageValue,
  type QuestionPayload,
} from "@/lib/questions";
import { cn } from "@/lib/utils";
import { renderMathInHtml } from "@/lib/math";
import { VerticalMath } from "@/components/questions/vertical-math";
import { WritingGridView } from "@/components/questions/writing-grid";

function Rich({
  html,
  className,
  inline = false,
}: {
  html: string;
  className?: string;
  inline?: boolean;
}) {
  const content = {
    __html: renderMathInHtml(groupRichImages(sanitizeRichHtml(html))),
  };
  if (inline) {
    return (
      <span
        className={cn("rich-text [&_p]:inline [&_p]:m-0", className)}
        dangerouslySetInnerHTML={content}
      />
    );
  }
  return <div className={cn("rich-text", className)} dangerouslySetInnerHTML={content} />;
}

/** One section of a primary paper: instruction, item list and its marks formula. */
export function GroupBlock({
  payload,
  showAnswers = false,
  bengali = true,
  className,
}: {
  payload: GroupPayload;
  showAnswers?: boolean;
  bengali?: boolean;
  className?: string;
}) {
  const t = useT();
  const count = sectionAnswerCount(payload);
  const marks = sectionMarks(payload);
  const shape = payload.shape ?? groupKindDef(payload.groupKind)?.shape ?? "pair";
  const number = (value: number) => (bengali ? toBengaliDigits(String(value)) : String(value));
  const rightColumn = stableShuffle(payload.items, payload.groupKind);

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <p className="min-w-0 flex-1 text-sm font-medium">{sectionInstruction(payload, bengali)}</p>
        <span className="shrink-0 rounded-full bg-surface px-2.5 py-0.5 text-xs tabular-nums text-muted-foreground">
          {number(payload.perItemMarks)}×{number(count)}={number(marks)}
        </span>
      </div>

      {payload.layout === "inline" &&
      shape !== "matching" &&
      !payload.items.some((it) => Boolean(it.verticalMath || it.writingGrid)) ? (
        <p className="text-sm leading-relaxed">
          {payload.items.map((item, index) => (
            <span key={index}>
              {index > 0 ? ", " : null}
              <Rich inline html={`${item.prompt}${item.meta ? ` — ${item.meta}` : ""}`} />
              {shape === "mcq" && item.options?.length ? (
                <span className="ml-1 inline-flex flex-wrap gap-x-3">
                  {item.options.map((option, optionIndex) => (
                    <span
                      key={optionIndex}
                      className={cn(
                        "inline-flex items-baseline gap-1",
                        showAnswers &&
                          optionIndex === (item.correctIndex ?? -1) &&
                          "font-medium text-brand-800",
                      )}
                    >
                      <span className="text-xs text-muted-foreground">
                        ({romanOptionKey(optionIndex)})
                      </span>
                      <Rich inline html={option} />
                    </span>
                  ))}
                </span>
              ) : null}
              {showAnswers && item.answer ? (
                <span className="ml-1 text-xs font-medium text-brand">
                  <Rich inline html={item.answer} />
                </span>
              ) : null}
            </span>
          ))}
        </p>
      ) : shape === "matching" ? (
        <>
          <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm">
            <ol className="flex flex-col gap-1.5">
              {payload.items.map((item, index) => (
                <li key={index} className="flex items-start gap-2">
                  <span className="shrink-0 font-medium text-muted-foreground">
                    ({groupItemLabel(index, bengali)})
                  </span>
                  <Rich html={item.prompt} className="min-w-0 flex-1" />
                </li>
              ))}
            </ol>
            <ol className="flex flex-col gap-1.5">
              {rightColumn.map((item, index) => (
                <li key={index} className="flex items-start gap-2">
                  <span className="shrink-0 font-medium text-muted-foreground">
                    ({matchingRightLabel(index, bengali)})
                  </span>
                  <Rich html={item.answer || item.prompt} className="min-w-0 flex-1" />
                </li>
              ))}
            </ol>
          </div>
          {showAnswers ? (
            <div className="flex flex-col gap-1 text-sm">
              <span className="text-xs font-medium tracking-wide text-brand uppercase">
                {t("Answer")}:
              </span>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {payload.items.map((item, index) => (
                  <div key={index} className="flex items-baseline gap-1">
                    <span className="shrink-0 text-muted-foreground">
                      ({groupItemLabel(index, bengali)})
                    </span>
                    <Rich html={item.prompt} />
                    <span className="text-muted-foreground">—</span>
                    {item.answer ? <Rich html={item.answer} /> : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <ol
          className={
            payload.items.some((it) => Boolean(it.verticalMath))
              ? "flex flex-wrap gap-x-8 gap-y-3"
              : "flex flex-col gap-2"
          }
        >
          {payload.items.map((item, index) => (
            <li key={index} className="flex flex-col gap-1.5 text-sm">
              <div className="flex items-start gap-2">
                <span className="shrink-0 font-medium text-muted-foreground">
                  ({groupItemLabel(index, bengali)})
                </span>
                {item.verticalMath ? (
                  <VerticalMath data={item.verticalMath} compact />
                ) : (
                  <div className="min-w-0 flex-1">
                    {item.prompt ? (
                      <Rich
                        html={`${item.prompt}${item.meta ? ` — ${item.meta}` : ""}`}
                        className="min-w-0"
                      />
                    ) : null}
                    {item.writingGrid ? (
                      <WritingGridView data={item.writingGrid} compact />
                    ) : null}
                  </div>
                )}
              </div>
              {shape === "mcq" && item.options?.length ? (
                <div className="flex flex-wrap gap-x-5 gap-y-1 pl-6">
                  {item.options.map((option, optionIndex) => (
                    <span
                      key={optionIndex}
                      className={cn(
                        "flex items-start gap-1.5",
                        showAnswers &&
                          optionIndex === (item.correctIndex ?? -1) &&
                          "font-medium text-brand-800",
                      )}
                    >
                      <span className="text-xs text-muted-foreground">
                        ({romanOptionKey(optionIndex)})
                      </span>
                      <Rich html={option} className="min-w-0" />
                    </span>
                  ))}
                </div>
              ) : null}
              {showAnswers && item.answer ? (
                <div className="flex items-start gap-1.5 pl-6">
                  <span className="shrink-0 text-xs font-medium tracking-wide text-brand uppercase">
                    {t("Answer")}:
                  </span>
                  <Rich html={item.answer} className="min-w-0 flex-1" />
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function QuestionBody({
  payload,
  showAnswers = false,
  language = "EN",
  showMarks = true,
  marks,
  questionTypeKey,
  startNumber,
  compact = false,
  className,
}: {
  payload: QuestionPayload;
  showAnswers?: boolean;
  /** Bengali and mixed questions number their CQ parts (ক), (খ), (গ) … */
  language?: QuestionLanguageValue;
  /** Print the mark beside each CQ part; the paper can hide them per group. */
  showMarks?: boolean;
  /** The question's total mark, for a gap-fill mark line (1×5=5). */
  marks?: number;
  /** The registry key, so the word-box gap type prints its own instruction. */
  questionTypeKey?: string | null;
  /** Starting question number for stimulus-based MCQ groups (e.g. 7 -> 7, 8). */
  startNumber?: number;
  compact?: boolean;
  className?: string;
}) {
  const t = useT();
  const bengali = language !== "EN";
  const tableCompletion = isCqPayload(payload) ? payload.tableCompletion : undefined;
  let gapNumber = 0;
  const tableTopRows = tableCompletion?.topRows?.map((row) =>
    row.map((cell) =>
      cell.gap
        ? {
            text: cell.text,
            gap: true,
            label: romanOptionKey(gapNumber++),
            colSpan: cell.colSpan ?? 1,
          }
        : {
            text: cell.text,
            gap: false,
            label: "",
            colSpan: cell.colSpan ?? 1,
          },
    ),
  );
  const tableRows = tableCompletion?.rows.map((row) =>
    row.map((cell) =>
      cell.gap
        ? {
            text: cell.text,
            gap: true,
            label: romanOptionKey(gapNumber++),
            colSpan: cell.colSpan ?? 1,
          }
        : {
            text: cell.text,
            gap: false,
            label: "",
            colSpan: cell.colSpan ?? 1,
          },
    ),
  );

  function tableCellContent(cell: { text: string; gap: boolean; label: string }) {
    if (!cell.gap) return <Rich html={cell.text} />;
    const { before, after } = splitGapCellText(cell.text);
    return (
      <span className="text-muted-foreground">
        {before ? <Rich html={before} inline /> : null}({cell.label}) ________
        {after ? <Rich html={after} inline /> : null}
      </span>
    );
  }

  const isWordBox = isCqPayload(payload) && isWordBoxKey(questionTypeKey);
  const gapCount = tableCompletion
    ? [...(tableTopRows ?? []), ...(tableRows ?? [])].reduce(
        (sum, row) => sum + row.filter((cell) => cell.gap).length,
        0,
      )
    : isCqPayload(payload)
      ? isWordBox
        ? GAP_FILL_WORDS_COUNT
        : (payload.gapAnswers?.length ?? 0)
      : 0;
  const matchingColumns = isCqPayload(payload) ? payload.matchingColumns : undefined;
  const matchingRows = matchingColumns?.rows ?? [];
  const matchingColumnCount = matchingRows[0]?.length ?? 0;
  const matchingOrders = matchingColumns
    ? Array.from({ length: Math.max(matchingColumnCount - 1, 0) }, (_, index) =>
        matchingColumnOrder(matchingRows, index + 1),
      )
    : [];
  const isPartsOfSentences =
    questionTypeKey?.trim().toLowerCase() === PARTS_OF_SENTENCES_KEY && Boolean(matchingColumns);
  const partsColumns = isPartsOfSentences ? partsOfSentencesColumns(matchingRows) : [];
  const partsCompleteRows = isPartsOfSentences ? matchingCompleteRows(matchingRows) : matchingRows;
  const partsRowCount = partsColumns.reduce(
    (max, column) => Math.max(max, column.entries.length),
    0,
  );
  const sentenceOrder = isCqPayload(payload) ? payload.sentenceOrder : undefined;
  const gapMarkLine = isCqPayload(payload)
    ? isPunctuationGroup(questionTypeKey ?? "")
      ? marks != null && marks > 0
        ? String(marks)
        : ""
      : gapFillMarksFormula(
          marks,
          matchingColumns
            ? partsCompleteRows.length
            : sentenceOrder
              ? sentenceOrder.sentences.length
              : gapCount,
        )
    : "";

  if (isGroupPayload(payload)) {
    return (
      <div className={cn("flex flex-col gap-4", className)}>
        <GroupBlock payload={payload} showAnswers={showAnswers} bengali={bengali} />
      </div>
    );
  }

  /** Options and the model answer of a CQ part, shared by both layouts below. */
  function partBody(part: CqPart) {
    return (
      <>
        {part.options && part.options.length >= 2 ? (
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 pl-7 text-sm">
            {part.options.map((option, index) => {
              const correct = showAnswers && index === (part.correctIndex ?? -1);
              return (
                <div
                  key={index}
                  className={cn(
                    "flex items-start gap-1.5 rounded-xl px-2 py-0.5",
                    correct ? "bg-brand-50 font-medium text-brand-800" : "",
                  )}
                >
                  <span className="shrink-0 text-xs text-muted-foreground">
                    ({romanOptionKey(index)})
                  </span>
                  <Rich html={option} className="min-w-0" />
                </div>
              );
            })}
          </div>
        ) : null}
        {showAnswers && part.answer ? (
          <div className="mt-2 border-t border-border/60 pt-2 text-sm">
            <span className="text-xs font-medium tracking-wide text-brand uppercase">
              {t("Answer")}
            </span>
            <Rich html={part.answer} />
          </div>
        ) : null}
      </>
    );
  }

  const hasVisibleContent = (html: string | null | undefined) =>
    Boolean(stripHtml(html ?? "") || /<(?:img|table|svg|hr)\b/i.test(html ?? ""));

  // A CQ with no stem and a single part is one written question (পত্র লিখন,
  // রচনা …): its part text is the prompt, printed without a (ক) label.
  const writtenPart =
    isCqPayload(payload) &&
    payload.parts.length === 1 &&
    !hasVisibleContent(payload.stem) &&
    hasVisibleContent(payload.parts[0].text)
      ? payload.parts[0]
      : null;

  return (
    <div className={cn("flex flex-col", compact ? "gap-1.5" : "gap-4", className)}>
      {isCqPayload(payload) &&
      (stripHtml(payload.passage ?? "") ||
        tableCompletion ||
        matchingColumns ||
        sentenceOrder ||
        isPunctuationGroup(questionTypeKey ?? "") ||
        isGapFillGroup(questionTypeKey ?? "")) ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            <p className="min-w-0 flex-1 text-sm font-medium">
              {isPartsOfSentences
                ? partsOfSentencesInstruction(partsCompleteRows.length, bengali)
                : matchingColumns
                  ? matchingColumnsInstruction(matchingRows.length, matchingColumnCount, bengali)
                  : tableCompletion
                    ? tableCompletionInstruction(tableCompletion.caption, bengali)
                    : sentenceOrder
                      ? sentenceOrderInstruction(bengali)
                      : gapFillInstruction(questionTypeKey, bengali)}
            </p>
            {showMarks && gapMarkLine ? (
              <span className="shrink-0 rounded-full bg-surface px-2.5 py-0.5 text-xs tabular-nums text-muted-foreground">
                {gapMarkLine}
              </span>
            ) : null}
          </div>
          {stripHtml(payload.passage ?? "") ? (
            isWordBox ? (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-center text-base">
                  <tbody>
                    <tr>
                      {wordBoxEntries(stripHtml(payload.passage ?? "")).map((word, index) => (
                        <td
                          key={index}
                          className="border border-foreground/40 px-2 py-1.5 align-middle"
                        >
                          {word}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="rounded-2xl border border-border bg-surface/60 p-[5px]">
                <Rich html={payload.passage ?? ""} className="text-base leading-relaxed" />
              </div>
            )
          ) : null}
        </div>
      ) : null}

      {tableCompletion && tableRows ? (
        <div className="overflow-x-auto">
          {tableCompletion.caption?.trim() ? (
            <div className="text-center text-sm font-semibold">
              (<Rich html={tableCompletion.caption} inline />)
            </div>
          ) : null}
          <table className="w-full table-fixed border-collapse text-sm">
            <thead>
              {tableTopRows?.map((row, rowIndex) => (
                <tr key={`top-${rowIndex}`}>
                  {row.map((cell, cellIndex) => (
                    <td
                      key={cellIndex}
                      colSpan={cell.colSpan}
                      className="border border-foreground/40 px-2 py-1 text-left align-top font-semibold [overflow-wrap:anywhere]"
                    >
                      {tableCellContent(cell)}
                    </td>
                  ))}
                </tr>
              ))}
              <tr>
                {tableCompletion.columns.map((column, index) => (
                  <th
                    key={index}
                    className="border border-foreground/40 px-2 py-1 text-center font-semibold [overflow-wrap:anywhere]"
                  >
                    <Rich html={column} inline />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableRows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, cellIndex) => (
                    <td
                      key={cellIndex}
                      colSpan={cell.colSpan}
                      className="border border-foreground/40 px-2 py-1 align-top [overflow-wrap:anywhere]"
                    >
                      {tableCellContent(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {matchingColumns ? (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            {isPartsOfSentences ? null : (
              <thead>
                <tr>
                  {matchingColumnHeadings(bengali, matchingColumnCount).map((heading, index) => (
                    <th
                      key={index}
                      className="border border-foreground/40 px-2 py-1 text-center font-semibold"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {isPartsOfSentences
                ? Array.from({ length: partsRowCount }, (_, rowIndex) => (
                    <tr key={rowIndex}>
                      {partsColumns.map((column, columnIndex) => {
                        const entry = column.entries[rowIndex];
                        return (
                          <td
                            key={columnIndex}
                            className="border border-foreground/40 px-2 py-1 align-top"
                          >
                            {entry ? <Rich html={entry.text} inline /> : null}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                : matchingRows.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      <td className="border border-foreground/40 px-2 py-1 align-top">
                        <span className="me-1 text-muted-foreground">
                          {matchingColumnLabel(0, rowIndex)}
                        </span>
                        <Rich html={row[0]} inline />
                      </td>
                      {matchingOrders.map((order, columnIndex) => {
                        const sourceIndex = order[rowIndex] ?? rowIndex;
                        return (
                          <td
                            key={columnIndex}
                            className="border border-foreground/40 px-2 py-1 align-top"
                          >
                            <span className="me-1 text-muted-foreground">
                              {matchingColumnLabel(columnIndex + 1, rowIndex)}
                            </span>
                            <Rich
                              html={matchingRows[sourceIndex]?.[columnIndex + 1] ?? ""}
                              inline
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {sentenceOrder ? (
        <ol className="flex list-none flex-col gap-1.5 text-sm">
          {sentenceOrder.sentences.map((sentence, index) => (
            <li key={index} className="flex items-start gap-2">
              <span className="shrink-0 font-medium text-muted-foreground">
                {sentenceOrderLabel(index)}
              </span>
              <div className="min-w-0 flex-1 leading-relaxed">
                <Rich html={sentence} inline />
              </div>
            </li>
          ))}
        </ol>
      ) : null}

      {showAnswers && matchingColumns ? (
        <div className="flex flex-col gap-1 text-sm">
          <span className="text-xs font-medium tracking-wide text-brand uppercase">
            {t("Answers")}
          </span>
          {(isPartsOfSentences ? partsCompleteRows : matchingRows).map((row, index) => (
            <div key={index} className="flex items-baseline gap-1.5">
              <span className="shrink-0 text-muted-foreground">
                ({cqPartLabel(cqPartKey(index), bengali)})
              </span>
              <Rich html={matchingColumnSentence(row)} inline />
            </div>
          ))}
        </div>
      ) : null}

      {showAnswers && sentenceOrder ? (
        <div className="flex items-baseline gap-2 text-sm">
          <span className="text-xs font-medium tracking-wide text-brand uppercase">
            {bengali ? "ক্রম" : "Order"}
          </span>
          <span className="font-medium">{sentenceOrderAnswer(sentenceOrder.positions)}</span>
        </div>
      ) : null}

      {isStimulusMcqPayload(payload) ? (
        <p className={cn("font-semibold", compact ? "text-sm" : "text-base")}>
          {formatStimulusInstruction(
            startNumber ?? 1,
            payload.stimulusMcqs?.length ?? 0,
            bengali,
            payload.instruction,
          )}
        </p>
      ) : null}

      {hasVisibleContent(payload.stem) ? (
        <Rich
          html={payload.stem}
          className={
            compact
              ? "text-sm leading-snug [&_p]:m-0"
              : "text-base leading-relaxed"
          }
        />
      ) : null}

      {showAnswers && isCqPayload(payload) && (payload.gapAnswers ?? []).length > 0 ? (
        <div className="flex flex-col gap-1 text-sm">
          <span className="text-xs font-medium tracking-wide text-brand uppercase">
            {t("Answers")}
          </span>
          {(payload.gapAnswers ?? []).map((answer, index) => (
            <div key={index} className="flex items-baseline gap-1.5">
              <span className="shrink-0 text-muted-foreground">
                ({tableCompletion ? romanOptionKey(index) : String.fromCharCode(97 + index)})
              </span>
              <Rich html={answer} />
            </div>
          ))}
        </div>
      ) : null}

      {writtenPart ? (
        <div className="flex flex-col gap-1">
          <Rich
            html={writtenPart.text}
            className={
              compact
                ? "text-sm leading-snug [&_p]:m-0"
                : "text-base leading-relaxed"
            }
          />
          {partBody(writtenPart)}
        </div>
      ) : null}

      {isStimulusMcqPayload(payload) ? (
        <div className={cn("flex flex-col", compact ? "gap-2.5" : "gap-4")}>
          {(payload.stimulusMcqs ?? []).map((mcq, mcqIndex) => {
            const qNum = (startNumber ?? 1) + mcqIndex;
            const qNumLabel = bengali ? toBengaliDigits(qNum) : String(qNum);
            const optionKeys = bengali ? ["ক", "খ", "গ", "ঘ"] : MCQ_OPTION_KEYS;
            const hasStatements = (mcq.statements ?? []).some((s) => stripHtml(s));
            return (
              <div
                key={mcq.id || mcqIndex}
                className={cn(
                  "flex flex-col rounded-xl border border-border/60 bg-surface/40",
                  compact ? "gap-1.5 p-2.5" : "gap-2.5 p-3.5",
                )}
              >
                <div className="flex items-start gap-2">
                  <span className="shrink-0 font-semibold tabular-nums text-foreground">
                    {qNumLabel}.
                  </span>
                  <div className="min-w-0 flex-1">
                    <Rich
                      html={mcq.stem}
                      className={
                        compact
                          ? "text-sm leading-snug [&_p]:m-0"
                          : "text-base leading-relaxed"
                      }
                    />
                  </div>
                </div>
                {hasStatements ? (
                  <div className="flex flex-col gap-1 pl-6 text-sm">
                    <ol className="flex flex-col gap-0.5">
                      {(mcq.statements ?? []).map((stmt, sIdx) =>
                        stripHtml(stmt) ? (
                          <li key={sIdx} className="flex items-start gap-2">
                            <span className="w-6 shrink-0 text-muted-foreground">
                              {romanOptionKey(sIdx)}.
                            </span>
                            <Rich html={stmt} className="min-w-0 flex-1 [&_p]:m-0" />
                          </li>
                        ) : null,
                      )}
                    </ol>
                    <p className="font-medium text-foreground">
                      {mcq.statementPrompt?.trim() ||
                        (bengali ? "নিচের কোনটি সঠিক?" : "Which of the following is correct?")}
                    </p>
                  </div>
                ) : null}
                <ol
                  className={
                    compact
                      ? "grid grid-cols-1 gap-1 pl-5 sm:grid-cols-2"
                      : "grid grid-cols-1 gap-2 pl-6 sm:grid-cols-2"
                  }
                >
                  {mcq.options.map((option, index) => {
                    const correct = index === mcq.correctIndex;
                    return (
                      <li
                        key={index}
                        className={cn(
                          "flex items-start text-sm",
                          compact
                            ? "gap-2 rounded-xl px-2.5 py-1 [&_p]:m-0"
                            : "gap-3 rounded-2xl px-3 py-2",
                          showAnswers && correct
                            ? "bg-brand-50 text-brand-800"
                            : "bg-surface/70",
                        )}
                      >
                        <span className="font-medium text-muted-foreground">
                          {optionKeys[index] ?? index + 1}.
                        </span>
                        <Rich html={option} className="min-w-0 flex-1" />
                        {showAnswers && correct ? (
                          <Badge variant="success">{t("Correct")}</Badge>
                        ) : null}
                      </li>
                    );
                  })}
                </ol>
                {showAnswers && mcq.explanation ? (
                  <div className="rounded-xl border border-border/60 px-3 py-2 text-sm">
                    <span className="text-xs font-medium tracking-wide text-brand uppercase">
                      {t("Explanation")}
                    </span>
                    <Rich html={mcq.explanation} />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : isMcqPayload(payload) ? (
        <>
          {(payload.statements ?? []).some((s) => stripHtml(s)) ? (
            <div className="flex flex-col gap-1 pl-4 text-sm">
              <ol className="flex flex-col gap-0.5">
                {(payload.statements ?? []).map((stmt, sIdx) =>
                  stripHtml(stmt) ? (
                    <li key={sIdx} className="flex items-start gap-2">
                      <span className="w-6 shrink-0 text-muted-foreground">
                        {romanOptionKey(sIdx)}.
                      </span>
                      <Rich html={stmt} className="min-w-0 flex-1 [&_p]:m-0" />
                    </li>
                  ) : null,
                )}
              </ol>
              <p className="font-medium text-foreground">
                {payload.statementPrompt?.trim() ||
                  (bengali ? "নিচের কোনটি সঠিক?" : "Which of the following is correct?")}
              </p>
            </div>
          ) : null}
          <ol
            className={
              compact
                ? "grid grid-cols-1 gap-1 sm:grid-cols-2"
                : "flex flex-col gap-2"
            }
          >
          {payload.options.map((option, index) => {
            const correct = index === payload.correctIndex;
            return (
              <li
                key={index}
                className={cn(
                  "flex items-start text-sm",
                  compact
                    ? "gap-2 rounded-xl px-2.5 py-1 [&_p]:m-0"
                    : "gap-3 rounded-2xl px-3 py-2",
                  showAnswers && correct ? "bg-brand-50 text-brand-800" : "bg-surface/70",
                )}
              >
                <span className="font-medium text-muted-foreground">
                  {MCQ_OPTION_KEYS[index] ?? index + 1}.
                </span>
                <Rich html={option} className="min-w-0 flex-1" />
                {showAnswers && correct ? <Badge variant="success">{t("Correct")}</Badge> : null}
              </li>
            );
          })}
        </ol>
        </>
      ) : null}

      {isCqPayload(payload) && !writtenPart ? (
        <div className={cn("flex flex-col", compact ? "gap-1.5" : "gap-3")}>
          {payload.parts.map((part) => (
            <div
              key={part.key}
              className={cn(
                "bg-surface/70",
                compact ? "rounded-xl px-2.5 py-1.5" : "rounded-2xl px-3 py-2",
              )}
            >
              <div className="flex items-start gap-2.5 text-sm">
                <span className="font-medium text-muted-foreground">
                  ({cqPartLabel(part.key, bengali)})
                </span>
                <Rich
                  html={part.text}
                  className={cn("min-w-0 flex-1", compact && "[&_p]:m-0")}
                />
                {showMarks ? (
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {t.plural(part.marks, {
                      one: "{count} mark",
                      other: "{count} marks",
                    })}
                  </span>
                ) : null}
              </div>
              {partBody(part)}
            </div>
          ))}
        </div>
      ) : null}

      {showAnswers && isMcqPayload(payload) && !isStimulusMcqPayload(payload) && payload.explanation ? (
        <div className="rounded-2xl border border-border/60 px-3 py-2 text-sm">
          <span className="text-xs font-medium tracking-wide text-brand uppercase">
            {t("Explanation")}
          </span>
          <Rich html={payload.explanation} />
        </div>
      ) : null}
    </div>
  );
}
