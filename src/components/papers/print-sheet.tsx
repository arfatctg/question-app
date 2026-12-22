import { Fragment, type CSSProperties } from "react";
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
import {
  cqPartLabel,
  formatStimulusInstruction,
  groupRichImages,
  hasCorrectAnswer,
  isCqPayload,
  isGroupPayload,
  isMcqPayload,
  isStimulusMcqPayload,
  romanOptionKey,
  sanitizeRichHtml,
  stripHtml,
  type CqPart,
  type QuestionPayload,
} from "@/lib/questions";
import {
  effectivePaperMarks,
  gapFillInstruction,
  gapFillMarksFormula,
  groupHeading,
  groupMarksFormula,
  groupMetaLine,
  groupPickNote,
  groupNumbering,
  groupPaperItems,
  isGapFillGroup,
  isGroupBlock,
  isGroupedGroup,
  isMatchingColumnsGroup,
  isPartGroup,
  isPassageGroup,
  isPunctuationGroup,
  isSentenceOrderGroup,
  isTableCompletionGroup,
  matchingColumnHeadings,
  matchingColumnLabel,
  matchingColumnOrder,
  matchingColumnSentence,
  matchingColumnsInstruction,
  matchingCompleteRows,
  partPlacements,
  partsBefore,
  partsOfSentencesColumns,
  partsOfSentencesInstruction,
  PASSAGE_INSTRUCTION,
  sentenceOrderAnswer,
  sentenceOrderInstruction,
  sentenceOrderLabel,
  splitGapCellText,
  tableCompletionInstruction,
  type PaperGroup,
} from "@/lib/paper-groups";
import type { PaperBuilderItem } from "@/lib/paper-types";
import {
  PAPER_DIMENSIONS_MM,
  PRINT_LABELS,
  PRINT_MARGIN_BOX,
  PRINT_OPTION_KEYS,
  effectivePrintOrientation,
  formatPrintDuration,
  formatPrintNumber,
  type PaperPrintOptions,
} from "@/lib/pdf/print-options";
import type { PaperPrintData } from "@/lib/paper-print";
import { hasBlankBoxSyntax, renderMathInHtml } from "@/lib/math";
import { VerticalMath } from "@/components/questions/vertical-math";
import { WritingGridView } from "@/components/questions/writing-grid";
import { PrintFit } from "./print-fit";
import { PrintImposition } from "./print-imposition";
import styles from "./print-sheet.module.css";

type PrintLabels = (typeof PRINT_LABELS)[keyof typeof PRINT_LABELS];

function Rich({ html, inline = false }: { html: string; inline?: boolean }) {
  const content = {
    __html: renderMathInHtml(groupRichImages(sanitizeRichHtml(html))),
  };
  if (inline) {
    return <span className={styles.richInline} dangerouslySetInnerHTML={content} />;
  }
  return <div className={styles.rich} dangerouslySetInnerHTML={content} />;
}

function partAnswer(part: CqPart, bengali: boolean) {
  const label = cqPartLabel(part.key, bengali);
  if (part.options && part.options.length >= 2) {
    const index = part.correctIndex ?? -1;
    const option = index >= 0 ? part.options[index] : undefined;
    return option ? { label: `(${label}) (${romanOptionKey(index)})`, html: option } : null;
  }
  return part.answer ? { label: `(${label})`, html: part.answer } : null;
}

function cqAnswers(payload: QuestionPayload, bengali: boolean, questionTypeKey?: string | null) {
  if (!isCqPayload(payload)) return [];
  // A story-ordering answer key is the printed letters in story order.
  if (payload.sentenceOrder?.sentences.length) {
    return [
      {
        key: "order",
        label: "",
        html: sentenceOrderAnswer(payload.sentenceOrder.positions),
      },
    ];
  }
  // A matching question's answer key is each A+B+C row read as one sentence.
  // Parts of sentences print only the rows every column completes.
  if (payload.matchingColumns?.rows.length) {
    const rows =
      questionTypeKey?.trim().toLowerCase() === PARTS_OF_SENTENCES_KEY
        ? matchingCompleteRows(payload.matchingColumns.rows)
        : payload.matchingColumns.rows;
    return rows.map((row, index) => {
      const key = String.fromCharCode(97 + index);
      return {
        key,
        label: `(${key})`,
        html: matchingColumnSentence(row),
      };
    });
  }
  const partAnswers = payload.parts.flatMap((part) => {
    const answer = partAnswer(part, bengali);
    return answer ? [{ key: part.key, ...answer }] : [];
  });
  if (partAnswers.length > 0) return partAnswers;
  // A gap-fill question keeps its answers one per (a)–(e) gap, not as parts.
  return (payload.gapAnswers ?? []).map((html, index) => {
    const key = String.fromCharCode(97 + index);
    return { key, label: `(${key})`, html };
  });
}

function groupAnswers(payload: GroupPayload, bengali: boolean) {
  const shape = payload.shape ?? groupKindDef(payload.groupKind)?.shape ?? "pair";
  return payload.items.flatMap((item, index) => {
    const answer = item.answer;
    if (!answer) return [];
    return [
      {
        key: String(index),
        label: `(${groupItemLabel(index, bengali)})`,
        html: shape === "matching" ? `${item.prompt} — ${answer}` : answer,
      },
    ];
  });
}

function GroupPrint({
  payload,
  bengali,
  format,
}: {
  payload: GroupPayload;
  bengali: boolean;
  format: (value: string | number) => string;
}) {
  const shape = payload.shape ?? groupKindDef(payload.groupKind)?.shape ?? "pair";
  const count = sectionAnswerCount(payload);
  const rightColumn = stableShuffle(payload.items, payload.groupKind);
  const hasVerticalMath = payload.items.some((it) => Boolean(it.verticalMath));
  const hasWritingGrid = payload.items.some((it) => Boolean(it.writingGrid));
  const singleGridItem =
    payload.items.length === 1 && payload.items[0].writingGrid
      ? payload.items[0]
      : null;
  const isLineMatching = payload.groupKind === "line_matching";
  const hasBlankBoxes = payload.items.some((it) => hasBlankBoxSyntax(it.prompt));

  return (
    <div className={styles.group}>
      <div className={styles.groupInstruction}>
        <span>
          {singleGridItem && stripHtml(singleGridItem.prompt)
            ? singleGridItem.prompt
            : sectionInstruction(payload, bengali)}
        </span>
        <span className={styles.groupFormula}>
          {singleGridItem
            ? format(sectionMarks(payload))
            : `${format(payload.perItemMarks)}×${format(count)}=${format(sectionMarks(payload))}`}
        </span>
      </div>

      {singleGridItem && singleGridItem.writingGrid ? (
        <WritingGridView data={singleGridItem.writingGrid} />
      ) : payload.layout === "inline" &&
        shape !== "matching" &&
        !hasVerticalMath &&
        !hasWritingGrid ? (
        <div className={styles.groupInline}>
          {payload.items.map((item, index) => (
            <Fragment key={index}>
              {index > 0 ? <span className={styles.groupInlineSep}>,</span> : null}{" "}
              <Rich html={item.prompt} inline />
              {shape === "mcq" && item.options?.length ? (
                <span className={styles.groupInlineChoices}>
                  {item.options.map((option, optionIndex) => (
                    <span key={optionIndex} className={styles.groupInlineChoice}>
                      <span>({romanOptionKey(optionIndex)})</span>
                      <Rich html={option} inline />
                    </span>
                  ))}
                </span>
              ) : null}
              {shape === "table" ? <span className={styles.groupBlank} aria-hidden /> : null}
            </Fragment>
          ))}
        </div>
      ) : shape === "matching" && isLineMatching ? (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "auto auto",
            justifyContent: "start",
            columnGap: "42mm",
            rowGap: "5px",
            paddingLeft: "10mm",
            marginTop: "4px",
          }}
        >
          {payload.items.map((item, index) => {
            const rightItem = rightColumn[index];
            return (
              <Fragment key={index}>
                <div style={{ textAlign: "center", fontWeight: 500 }}>
                  <Rich html={item.prompt} />
                </div>
                <div style={{ textAlign: "center", fontWeight: 500 }}>
                  <Rich html={rightItem?.answer || rightItem?.prompt || ""} />
                </div>
              </Fragment>
            );
          })}
        </div>
      ) : shape === "matching" ? (
        <div className={styles.groupMatch}>
          <ol className={styles.groupItems}>
            {payload.items.map((item, index) => (
              <li key={index} className={styles.groupItem}>
                <span className={styles.groupKey}>({groupItemLabel(index, bengali)})</span>
                <Rich html={item.prompt} />
              </li>
            ))}
          </ol>
          <ol className={styles.groupItems}>
            {rightColumn.map((item, index) => (
              <li key={index} className={styles.groupItem}>
                <span className={styles.groupKey}>({matchingRightLabel(index, bengali)})</span>
                <Rich html={item.answer || item.prompt} />
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <ol
          className={
            hasVerticalMath
              ? `${styles.groupItems} ${styles.groupVerticalMath}`
              : shape === "pair" && hasBlankBoxes
                ? `${styles.groupItems} ${styles.groupBoxPairs}`
                : shape === "pair"
                  ? `${styles.groupItems} ${styles.groupPairs}`
                  : styles.groupItems
          }
        >
          {payload.items.map((item, index) => (
            <li key={index} className={styles.groupItem}>
              <span className={styles.groupKey}>({groupItemLabel(index, bengali)})</span>
              <div className={styles.groupItemBody}>
                {item.verticalMath ? (
                  <VerticalMath data={item.verticalMath} />
                ) : item.prompt ? (
                  <Rich html={item.prompt} />
                ) : null}
                {item.writingGrid ? <WritingGridView data={item.writingGrid} /> : null}
                {(() => {
                  const imgs = [
                    ...(item.imageUrls ?? []),
                    ...(item.imageUrl && !(item.imageUrls ?? []).includes(item.imageUrl)
                      ? [item.imageUrl]
                      : []),
                  ];
                  if (imgs.length === 0) return null;
                  return (
                    <div className="mt-1.5 flex flex-wrap items-center gap-4">
                      {imgs.map((src, imgIdx) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={imgIdx}
                          src={src}
                          alt=""
                          className="max-h-24 w-auto object-contain"
                        />
                      ))}
                    </div>
                  );
                })()}
                {shape === "mcq" && item.options?.length ? (
                  <div className={styles.groupChoices}>
                    {item.options.map((option, optionIndex) => (
                      <span key={optionIndex} className={styles.groupChoice}>
                        <span>({romanOptionKey(optionIndex)})</span>
                        <Rich html={option} />
                      </span>
                    ))}
                  </div>
                ) : null}
                {shape === "table" ? <span className={styles.groupBlank} aria-hidden /> : null}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function InlineAnswer({
  payload,
  labels,
  optionKey,
  bengali,
  questionTypeKey,
  startNumber = 1,
  format,
}: {
  payload: QuestionPayload;
  labels: PrintLabels;
  optionKey: (index: number) => string;
  bengali: boolean;
  questionTypeKey?: string | null;
  startNumber?: number;
  format?: (value: string | number) => string;
}) {
  if (isStimulusMcqPayload(payload)) {
    const answered = (payload.stimulusMcqs ?? [])
      .map((mcq, idx) => ({ mcq, num: startNumber + idx }))
      .filter(({ mcq }) => mcq.correctIndex >= 0 && mcq.correctIndex < mcq.options.length);
    if (answered.length === 0) return null;
    const fmt = format ?? ((v: string | number) => String(v));
    return (
      <div className={styles.answerInline}>
        <span className={styles.answerLabel}>{labels.answer}</span>
        {answered.map(({ mcq, num }) => {
          const key = optionKey(mcq.correctIndex);
          const option = mcq.options[mcq.correctIndex];
          return (
            <div key={mcq.id || num} className={styles.answerLine}>
              <strong>({fmt(num)}) {key}.</strong>
              {option ? <Rich html={option} /> : null}
              {mcq.explanation ? <Rich html={mcq.explanation} /> : null}
            </div>
          );
        })}
      </div>
    );
  }
  if (isMcqPayload(payload)) {
    if (!hasCorrectAnswer(payload)) return null;
    const key = optionKey(payload.correctIndex);
    const option = payload.options[payload.correctIndex];
    return (
      <div className={styles.answerInline}>
        <span className={styles.answerLabel}>{labels.answer}</span>
        <span className={styles.answerLine}>
          <strong>{key}.</strong>
          {option ? <Rich html={option} /> : null}
        </span>
        {payload.explanation ? (
          <>
            <span className={styles.answerLabel}>{labels.explanation}</span>
            <Rich html={payload.explanation} />
          </>
        ) : null}
      </div>
    );
  }

  const answered = isGroupPayload(payload)
    ? groupAnswers(payload, bengali)
    : cqAnswers(payload, bengali, questionTypeKey);
  if (answered.length === 0) return null;

  return (
    <div className={styles.answerInline}>
      <span className={styles.answerLabel}>{labels.answer}</span>
      {answered.map((answer) => (
        <div key={answer.key} className={styles.answerLine}>
          <strong>{answer.label}</strong>
          <Rich html={answer.html} />
        </div>
      ))}
    </div>
  );
}

function AnswerEntry({
  item,
  index,
  startNumber,
  labels,
  format,
  optionKey,
  bengali,
}: {
  item: PaperBuilderItem;
  index: number;
  startNumber?: number;
  labels: PrintLabels;
  format: (value: string | number) => string;
  optionKey: (index: number) => string;
  bengali: boolean;
}) {
  const payload = item.snapshot.payload;

  if (isStimulusMcqPayload(payload)) {
    const base = startNumber ?? index + 1;
    const answered = (payload.stimulusMcqs ?? [])
      .map((mcq, idx) => ({ mcq, num: base + idx }))
      .filter(({ mcq }) => mcq.correctIndex >= 0 && mcq.correctIndex < mcq.options.length);
    if (answered.length === 0) return null;
    return (
      <>
        {answered.map(({ mcq, num }) => {
          const key = optionKey(mcq.correctIndex);
          const option = mcq.options[mcq.correctIndex];
          return (
            <li key={`${item.questionId}-${num}`} className={styles.answerItem}>
              <span className={styles.answerItemHead}>{format(num)}.</span>{" "}
              <strong>{key}.</strong> {option ? <Rich html={option} /> : null}
              {mcq.explanation ? (
                <div className={styles.answerInline}>
                  <span className={styles.answerLabel}>{labels.explanation}</span>
                  <Rich html={mcq.explanation} />
                </div>
              ) : null}
            </li>
          );
        })}
      </>
    );
  }

  if (isMcqPayload(payload)) {
    if (!hasCorrectAnswer(payload)) return null;
    const key = optionKey(payload.correctIndex);
    const option = payload.options[payload.correctIndex];
    return (
      <li className={styles.answerItem}>
        <span className={styles.answerItemHead}>{format(index + 1)}.</span> <strong>{key}.</strong>{" "}
        {option ? <Rich html={option} /> : null}
        {payload.explanation ? (
          <div className={styles.answerInline}>
            <span className={styles.answerLabel}>{labels.explanation}</span>
            <Rich html={payload.explanation} />
          </div>
        ) : null}
      </li>
    );
  }

  const answered = isGroupPayload(payload)
    ? groupAnswers(payload, bengali)
    : cqAnswers(payload, bengali, item.snapshot.questionTypeKey);
  if (answered.length === 0) return null;

  return (
    <li className={styles.answerItem}>
      <span className={styles.answerItemHead}>{format(index + 1)}.</span>
      {answered.map((answer) => (
        <div key={answer.key} className={styles.answerLine}>
          <strong>{answer.label}</strong>
          <Rich html={answer.html} />
        </div>
      ))}
    </li>
  );
}

export function PrintSheet({
  paper,
  options,
}: {
  paper: PaperPrintData;
  options: PaperPrintOptions;
}) {
  const labels = PRINT_LABELS[options.labels];
  const bengali = options.labels === "bn";
  const format = (value: string | number) => formatPrintNumber(value, options.numerals);
  const optionKeys = PRINT_OPTION_KEYS[options.labels];
  const optionKey = (index: number) =>
    optionKeys[index] ?? formatPrintNumber(index + 1, options.numerals);

  const institutionName = (bengali && paper.institution.nameBn) || paper.institution.name;
  const examName = bengali ? paper.examNameBn || paper.examName : paper.examName;
  const className = bengali ? paper.classNameBn || paper.className : paper.className;
  const subjectName = bengali ? paper.subjectNameBn || paper.subjectName : paper.subjectName;
  const setLabel = bengali ? paper.setNameBn || paper.setName : paper.setName || paper.setNameBn;
  const showAnswerSheet = options.answerSheet && paper.paperType === "MCQ";

  const answerKeyItems =
    options.answers === "separate"
      ? paper.items
          .map((item, index) => ({ item, index }))
          .filter(({ item }) => {
            const payload = item.snapshot.payload;
            if (isMcqPayload(payload)) return true;
            if (isGroupPayload(payload)) {
              return groupAnswers(payload, bengali).length > 0;
            }
            return cqAnswers(payload, bengali, item.snapshot.questionTypeKey).length > 0;
          })
      : [];

  const effectiveOrientation = effectivePrintOrientation(options);
  const paperDims = PAPER_DIMENSIONS_MM[options.paperSize];
  const sheetWmm =
    effectiveOrientation === "landscape" ? paperDims.height : paperDims.width;
  const sheetHmm =
    effectiveOrientation === "landscape" ? paperDims.width : paperDims.height;
  const marginBox = PRINT_MARGIN_BOX[options.margin];

  const sheetClass = [
    styles.sheet,
    effectiveOrientation === "landscape" ? styles.landscape : "",
    options.columns > 1 ? styles[`col${options.columns}`] : "",
    options.boldQuestionTitles ? styles.boldQuestionTitles : "",
  ]
    .filter(Boolean)
    .join(" ");

  // Saved groups print with the type names captured when they were saved.
  const printGroups = paper.sections
    ? groupPaperItems(paper.items, paper.sections).map((group) => {
        const saved = paper.sections?.find((section) => section.key === group.key);
        return saved
          ? {
              ...group,
              title: saved.title,
              label: saved.label,
              labelBn: saved.labelBn,
            }
          : group;
      })
    : null;
  const headerMarks = printGroups ? effectivePaperMarks(printGroups) : paper.totalMarks;
  const numbering = printGroups ? groupNumbering(printGroups, bengali) : null;
  const placements = printGroups ? partPlacements(printGroups) : new Map<string, never>();

  const partBanner = (group: PaperGroup) => {
    const text = group.title.trim();
    if (!text) return null;
    return (
      <div
        className={[
          styles.partBanner,
          group.partBackground !== false ? styles.partBannerFilled : "",
          group.partBold === false ? styles.partBannerNormal : "",
          group.partAlign === "center"
            ? styles.partAlignCenter
            : group.partAlign === "right"
              ? styles.partAlignRight
              : styles.partAlignLeft,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {text}
      </div>
    );
  };
  const partItem = (part: PaperGroup) => {
    const banner = partBanner(part);
    return banner ? (
      <li key={part.key} className={styles.partBannerItem}>
        {banner}
      </li>
    ) : null;
  };

  const renderQuestion = (
    item: PaperBuilderItem,
    label: string,
    sub = false,
    showMarks = true,
    startNumber = 1,
  ) => {
    const payload = item.snapshot.payload;
    if (isStimulusMcqPayload(payload)) {
      const subMcqs = payload.stimulusMcqs ?? [];
      const renderSubMcq = (mcq: (typeof subMcqs)[number], mcqIndex: number) => {
        const hasStatements = (mcq.statements ?? []).some((s) => stripHtml(s));
        return (
          <div
            key={mcq.id || mcqIndex}
            className={styles.questionHead}
            style={{ marginTop: "4px" }}
          >
            <span className={styles.number}>{format(startNumber + mcqIndex)}.</span>
            <div className={styles.questionBody}>
              <div className={styles.questionStem}>
                <Rich html={mcq.stem} />
              </div>
              {hasStatements ? (
                <div style={{ margin: "2px 0 4px" }}>
                  <ol style={{ listStyle: "none", paddingLeft: "14px", margin: 0 }}>
                    {(mcq.statements ?? []).map((stmt, sIdx) =>
                      stripHtml(stmt) ? (
                        <li
                          key={sIdx}
                          style={{ display: "flex", gap: "6px", alignItems: "baseline" }}
                        >
                          <span>{romanOptionKey(sIdx)}.</span>
                          <Rich html={stmt} />
                        </li>
                      ) : null,
                    )}
                  </ol>
                  <p style={{ fontWeight: 600, margin: "2px 0 0" }}>
                    {mcq.statementPrompt?.trim() ||
                      (bengali ? "নিচের কোনটি সঠিক?" : "Which of the following is correct?")}
                  </p>
                </div>
              ) : null}
              <ol className={styles.options}>
                {mcq.options.map((option, optionIndex) => (
                  <li key={optionIndex} className={styles.option}>
                    <span className={styles.optionKey}>{optionKey(optionIndex)}</span>
                    <Rich html={option} />
                  </li>
                ))}
              </ol>
            </div>
          </div>
        );
      };
      const firstSub = subMcqs[0];
      const restSubs = subMcqs.slice(1);
      return (
        <li
          key={`${item.questionId}-${label}`}
          className={sub ? styles.subQuestion : styles.question}
          data-stimulus-group="true"
          style={{ breakInside: "auto", pageBreakInside: "auto" }}
        >
          <div
            data-stimulus-chunk="true"
            style={{ breakInside: "avoid", pageBreakInside: "avoid" }}
          >
            <p className={styles.passageInstruction}>
              {formatStimulusInstruction(
                startNumber,
                subMcqs.length,
                bengali,
                payload.instruction,
              )}
            </p>
            {stripHtml(payload.stem ?? "") ? (
              <div className={styles.questionStem}>
                <Rich html={payload.stem} />
              </div>
            ) : null}
            {firstSub ? renderSubMcq(firstSub, 0) : null}
            {restSubs.length === 0 && options.answers === "inline" ? (
              <InlineAnswer
                payload={payload}
                labels={labels}
                optionKey={optionKey}
                bengali={bengali}
                questionTypeKey={item.snapshot.questionTypeKey}
                startNumber={startNumber}
                format={format}
              />
            ) : null}
          </div>
          {restSubs.map((mcq, offset) => {
            const mcqIndex = offset + 1;
            const isLast = mcqIndex === subMcqs.length - 1;
            return (
              <div
                key={mcq.id || mcqIndex}
                data-stimulus-chunk="true"
                style={{ breakInside: "avoid", pageBreakInside: "avoid" }}
              >
                {renderSubMcq(mcq, mcqIndex)}
                {isLast && options.answers === "inline" ? (
                  <InlineAnswer
                    payload={payload}
                    labels={labels}
                    optionKey={optionKey}
                    bengali={bengali}
                    questionTypeKey={item.snapshot.questionTypeKey}
                    startNumber={startNumber}
                    format={format}
                  />
                ) : null}
              </div>
            );
          })}
        </li>
      );
    }
    const gapFillPassage =
      isCqPayload(payload) && stripHtml(payload.passage ?? "") ? (payload.passage ?? "") : "";
    const tableCompletion = isCqPayload(payload) ? payload.tableCompletion : undefined;
    const matchingColumns = isCqPayload(payload) ? payload.matchingColumns : undefined;
    const sentenceOrder = isCqPayload(payload) ? payload.sentenceOrder : undefined;
    const matchingRows = matchingColumns?.rows ?? [];
    const matchingColumnCount = matchingRows[0]?.length ?? 0;
    const matchingOrders = matchingColumns
      ? Array.from({ length: Math.max(matchingColumnCount - 1, 0) }, (_, index) =>
          matchingColumnOrder(matchingRows, index + 1),
        )
      : [];
    const isPartsOfSentences =
      item.snapshot.questionTypeKey?.trim().toLowerCase() === PARTS_OF_SENTENCES_KEY;
    const partsColumns = isPartsOfSentences ? partsOfSentencesColumns(matchingRows) : [];
    const partsCompleteRows = isPartsOfSentences
      ? matchingCompleteRows(matchingRows)
      : matchingRows;
    const partsRowCount = partsColumns.reduce(
      (max, column) => Math.max(max, column.entries.length),
      0,
    );
    let tableGapNumber = 0;
    const tableTopRows = tableCompletion?.topRows?.map((row) =>
      row.map((cell) =>
        cell.gap
          ? {
              text: cell.text,
              gap: true,
              label: romanOptionKey(tableGapNumber++),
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
              label: romanOptionKey(tableGapNumber++),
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
    const tableGapCount = [...(tableTopRows ?? []), ...(tableRows ?? [])].reduce(
      (sum, row) => sum + row.filter((cell) => cell.gap).length,
      0,
    );

    function tableCellContent(cell: { text: string; gap: boolean; label: string }) {
      if (!cell.gap) return <Rich html={cell.text} />;
      const { before, after } = splitGapCellText(cell.text);
      return (
        <span className={styles.completionGap}>
          {before ? <Rich html={before} inline /> : null}({cell.label}) ________
          {after ? <Rich html={after} inline /> : null}
        </span>
      );
    }
    const isWordBox = isWordBoxKey(item.snapshot.questionTypeKey);
    const punctuationGroup = isPunctuationGroup(item.snapshot.questionTypeKey ?? "");
    const gapCount = matchingColumns
      ? partsCompleteRows.length
      : tableCompletion
        ? tableGapCount
        : sentenceOrder
          ? sentenceOrder.sentences.length
          : isCqPayload(payload)
            ? isWordBox
              ? GAP_FILL_WORDS_COUNT
              : (payload.gapAnswers?.length ?? 0)
            : 0;
    // A written question (Letter, Fill in the blanks …) is one short part:
    // print it without a key and with the mark the teacher gave the item.
    const writtenPart =
      isCqPayload(payload) &&
      payload.parts.length === 1 &&
      !stripHtml(payload.stem ?? "") &&
      stripHtml(payload.parts[0].text ?? "")
        ? payload.parts[0]
        : null;
    const hasTitleBlock = Boolean(
      gapFillPassage ||
        tableCompletion ||
        matchingColumns ||
        sentenceOrder ||
        punctuationGroup ||
        isGapFillGroup(item.snapshot.questionTypeKey ?? ""),
    );
    return (
      <li
        key={`${item.questionId}-${label}`}
        className={sub ? styles.subQuestion : styles.question}
      >
        <div className={styles.questionHead}>
          <span className={sub ? styles.subKey : styles.number}>{label}</span>
          <div className={styles.questionBody}>
            {isGroupPayload(payload) ? (
              <GroupPrint payload={payload} bengali={bengali} format={format} />
            ) : (
              <>
                {hasTitleBlock ? (
                  <>
                    <div className={styles.gapFillHead}>
                      <p className={styles.gapFillInstruction}>
                        {isPartsOfSentences
                          ? partsOfSentencesInstruction(
                              partsCompleteRows.length,
                              item.snapshot.language !== "EN",
                            )
                          : matchingColumns
                            ? matchingColumnsInstruction(
                                matchingRows.length,
                                matchingColumnCount,
                                item.snapshot.language !== "EN",
                              )
                            : tableCompletion
                              ? tableCompletionInstruction(
                                  tableCompletion.caption,
                                  item.snapshot.language !== "EN",
                                )
                              : sentenceOrder
                                ? sentenceOrderInstruction(item.snapshot.language !== "EN")
                                : gapFillInstruction(item.snapshot.questionTypeKey, bengali)}
                      </p>
                      {showMarks ? (
                        <span className={styles.gapFillFormula}>
                          {punctuationGroup
                            ? format(item.marks)
                            : gapFillMarksFormula(item.marks, gapCount, format)}
                        </span>
                      ) : null}
                    </div>
                    {gapFillPassage ? (
                      isWordBox ? (
                        <table className={styles.wordBoxTable}>
                          <tbody>
                            <tr>
                              {wordBoxEntries(stripHtml(gapFillPassage)).map((word, index) => (
                                <td key={index}>{word}</td>
                              ))}
                            </tr>
                          </tbody>
                        </table>
                      ) : (
                        <div className={styles.boxedPassage}>
                          <Rich html={gapFillPassage} />
                        </div>
                      )
                    ) : null}
                  </>
                ) : null}
                {tableCompletion && tableRows ? (
                  <>
                    {tableCompletion.caption?.trim() ? (
                      <div className={styles.completionCaption}>
                        (
                        <Rich html={tableCompletion.caption} inline />)
                      </div>
                    ) : null}
                    <table className={styles.completionTable}>
                      <thead>
                        {tableTopRows?.map((row, rowIndex) => (
                          <tr key={`top-${rowIndex}`}>
                            {row.map((cell, cellIndex) => (
                              <td
                                key={cellIndex}
                                colSpan={cell.colSpan}
                                className={styles.completionBandCell}
                              >
                                {tableCellContent(cell)}
                              </td>
                            ))}
                          </tr>
                        ))}
                        <tr>
                          {tableCompletion.columns.map((column, index) => (
                            <th key={index}>
                              <Rich html={column} />
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {tableRows.map((row, rowIndex) => (
                          <tr key={rowIndex}>
                            {row.map((cell, cellIndex) => (
                              <td key={cellIndex} colSpan={cell.colSpan}>
                                {tableCellContent(cell)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                ) : null}
                {matchingColumns ? (
                  <table className={styles.completionTable}>
                    {isPartsOfSentences ? null : (
                      <thead>
                        <tr>
                          {matchingColumnHeadings(
                            item.snapshot.language !== "EN",
                            matchingColumnCount,
                          ).map((heading, index) => (
                            <th key={index}>{heading}</th>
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
                                  <td key={columnIndex}>
                                    {entry ? <Rich html={entry.text} inline /> : null}
                                  </td>
                                );
                              })}
                            </tr>
                          ))
                        : matchingRows.map((row, rowIndex) => (
                            <tr key={rowIndex}>
                              <td>
                                <span className={styles.completionGap}>
                                  {matchingColumnLabel(0, rowIndex)}{" "}
                                </span>
                                <Rich html={row[0]} inline />
                              </td>
                              {matchingOrders.map((order, columnIndex) => {
                                const sourceIndex = order[rowIndex] ?? rowIndex;
                                return (
                                  <td key={columnIndex}>
                                    <span className={styles.completionGap}>
                                      {matchingColumnLabel(columnIndex + 1, rowIndex)}{" "}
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
                ) : null}
                {sentenceOrder ? (
                  <ol className={styles.sentenceOrder}>
                    {sentenceOrder.sentences.map((sentence, index) => (
                      <li key={index} className={styles.sentenceOrderItem}>
                        <span className={styles.sentenceOrderLabel}>
                          {sentenceOrderLabel(index)}
                        </span>
                        <div className={styles.sentenceOrderText}>
                          <Rich html={sentence} inline />
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : null}
                <div className={hasTitleBlock ? undefined : styles.questionStem}>
                  <Rich html={payload.stem} />
                </div>
              </>
            )}

            {isMcqPayload(payload) ? (
              <>
                {(payload.statements ?? []).some((s) => stripHtml(s)) ? (
                  <div style={{ margin: "2px 0 4px" }}>
                    <ol style={{ listStyle: "none", paddingLeft: "14px", margin: 0 }}>
                      {(payload.statements ?? []).map((stmt, sIdx) =>
                        stripHtml(stmt) ? (
                          <li
                            key={sIdx}
                            style={{ display: "flex", gap: "6px", alignItems: "baseline" }}
                          >
                            <span>{romanOptionKey(sIdx)}.</span>
                            <Rich html={stmt} />
                          </li>
                        ) : null,
                      )}
                    </ol>
                    <p style={{ fontWeight: 600, margin: "2px 0 0" }}>
                      {payload.statementPrompt?.trim() ||
                        (bengali ? "নিচের কোনটি সঠিক?" : "Which of the following is correct?")}
                    </p>
                  </div>
                ) : null}
                <ol className={styles.options}>
                  {payload.options.map((option, optionIndex) => (
                    <li key={optionIndex} className={styles.option}>
                      <span className={styles.optionKey}>{optionKey(optionIndex)}</span>
                      <Rich html={option} />
                    </li>
                  ))}
                </ol>
              </>
            ) : null}

            {isCqPayload(payload) ? (
              <div className={styles.parts}>
                {payload.parts.map((part) => {
                  const written = writtenPart?.key === part.key;
                  return (
                    <div key={part.key} className={styles.part}>
                      {written ? null : (
                        <span className={styles.partKey}>({cqPartLabel(part.key, bengali)})</span>
                      )}
                      <div className={styles.partText}>
                        <div className={written ? styles.writtenPartText : undefined}>
                          <Rich html={part.text} />
                        </div>
                        {part.options && part.options.length >= 2 ? (
                          <div className={styles.partOptions}>
                            {part.options.map((option, optionIndex) => (
                              <div key={optionIndex} className={styles.partOption}>
                                <span className={styles.partOptionKey}>
                                  ({romanOptionKey(optionIndex)})
                                </span>
                                <Rich html={option} />
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                      {showMarks && !punctuationGroup ? (
                        <span className={styles.partMarks}>
                          {format(written ? item.marks : part.marks)}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}

            {options.answers === "inline" ? (
              <InlineAnswer
                payload={payload}
                labels={labels}
                optionKey={optionKey}
                bengali={bengali}
                questionTypeKey={item.snapshot.questionTypeKey}
              />
            ) : null}
          </div>
        </div>
      </li>
    );
  };

  // A Seen/Unseen passage prints as a reading block: bold instruction, the
  // passage text, and no number or mark.
  const renderPassage = (item: PaperBuilderItem, instruction: string) => {
    const payload = item.snapshot.payload;
    const stem = isCqPayload(payload) ? (payload.stem ?? "") : "";
    const body = stripHtml(stem)
      ? stem
      : isCqPayload(payload)
        ? payload.parts
            .map((part) => part.text)
            .filter((text) => stripHtml(text))
            .join("<br/>")
        : "";
    return (
      <div key={item.questionId} className={styles.passage}>
        <p className={styles.passageInstruction}>{instruction}</p>
        {body ? <Rich html={body} /> : null}
        {options.answers === "inline" ? (
          <InlineAnswer
            payload={payload}
            labels={labels}
            optionKey={optionKey}
            bengali={bengali}
            questionTypeKey={item.snapshot.questionTypeKey}
          />
        ) : null}
      </div>
    );
  };

  const paperContent = (
    <>
      <header className={styles.header}>
              <div className={styles.brandRow}>
                {options.showLogo && paper.institution.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={paper.institution.logoUrl} alt="" className={styles.logo} />
                ) : null}
                <div>
                  <h1 className={styles.institution}>{institutionName}</h1>
                </div>
              </div>

              {setLabel ? <p className={styles.setName}>{setLabel}</p> : null}

              <div className={styles.titleBlock}>
                {examName ? <p className={styles.examName}>{examName}</p> : null}
                <p className={styles.classLine}>{className}</p>
                <p className={styles.subjectLine}>{subjectName}</p>
                <div className={styles.meta}>
                  {paper.durationMin ? (
                    <span>
                      {labels.time}—{" "}
                      {formatPrintDuration(paper.durationMin, options.labels, options.numerals)}
                    </span>
                  ) : (
                    <span />
                  )}
                  <span>
                    {labels.totalMarks}— {format(headerMarks)}
                  </span>
                </div>
                {options.showStudentBox ? (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "2fr 1fr",
                      border: "1.25px solid #111",
                      marginTop: "6px",
                      fontSize: "0.95em",
                    }}
                  >
                    <div style={{ padding: "4px 8px 10px", textAlign: "left" }}>
                      <strong>{bengali ? "নাম:" : "Name:"}</strong>
                    </div>
                    <div
                      style={{
                        padding: "4px 8px 10px",
                        borderLeft: "1.25px solid #111",
                        textAlign: "left",
                      }}
                    >
                      <strong>{bengali ? "রোল:" : "Roll:"}</strong>
                    </div>
                  </div>
                ) : null}
                {showAnswerSheet ? (
                  <div className={styles.answerSheet}>
                    <span className={styles.answerSheetField}>
                      <b>{labels.studentName}:</b>
                      <span className={styles.blank} aria-hidden />
                    </span>
                    <span className={styles.answerSheetField}>
                      <b>{labels.rollNumber}:</b>
                      <span className={styles.blank} aria-hidden />
                    </span>
                  </div>
                ) : null}
              </div>
            </header>

            {paper.instructions ? (
              <section className={styles.instructions}>
                <h3>{labels.instructions}</h3>
                <p>{paper.instructions}</p>
              </section>
            ) : null}

            {printGroups && numbering ? (
              <div className={styles.groups}>
                {printGroups.map((group) => {
                  const heading = groupHeading(group, bengali);
                  const showHeading =
                    !isGroupBlock(group.key) &&
                    !group.hideTitle &&
                    ((!isGapFillGroup(group.key) &&
                      !isPunctuationGroup(group.key) &&
                      !isTableCompletionGroup(group.items) &&
                      !isMatchingColumnsGroup(group.items) &&
                      !isSentenceOrderGroup(group.items)) ||
                      Boolean(group.title.trim()));
                  // The "answer any N" pick belongs to the title; when the title
                  // is hidden it prints beside the instruction instead.
                  const pick = showHeading ? groupPickNote(group, bengali, format) : "";
                  const headingText = pick ? `${heading} ${pick}` : heading;
                  const note = showHeading
                    ? group.instruction.trim()
                    : groupMetaLine(group, bengali, format);

                  if (isPartGroup(group.key)) {
                    if (placements.has(group.key)) return null;
                    return <Fragment key={group.key}>{partBanner(group)}</Fragment>;
                  }

                  if (isPassageGroup(group.key)) {
                    const instruction = group.instruction.trim() || PASSAGE_INSTRUCTION;
                    return (
                      <section key={group.key} className={styles.passageBlock}>
                        {group.items.map((item) => (
                          <Fragment key={item.questionId}>
                            {partsBefore(printGroups, placements, group.key, item.questionId).map(
                              (part) => {
                                const banner = partBanner(part);
                                return banner ? <div key={part.key}>{banner}</div> : null;
                              },
                            )}
                            {renderPassage(item, instruction)}
                          </Fragment>
                        ))}
                      </section>
                    );
                  }

                  if (isGroupedGroup(group)) {
                    const number = numbering.group.get(group.key) ?? 0;
                    const formula = groupMarksFormula(group, format);
                    return (
                      <section key={group.key} className={styles.groupBlock}>
                        <div className={styles.groupHeadStart}>
                          <span className={styles.number}>{format(number)}.</span>
                          {showHeading ? (
                            <h3 className={styles.groupTitleInline}>{headingText}</h3>
                          ) : null}
                          {note ? <span className={styles.groupNoteInline}>{note}</span> : null}
                          {formula ? (
                            <span className={styles.groupFormulaInline}>{formula}</span>
                          ) : null}
                        </div>
                        <ol className={styles.subQuestions}>
                          {group.items.map((item) => (
                            <Fragment key={item.questionId}>
                              {partsBefore(printGroups, placements, group.key, item.questionId).map(
                                partItem,
                              )}
                              {renderQuestion(
                                item,
                                `(${numbering.sub.get(item.questionId) ?? ""})`,
                                true,
                                !group.hideMarks,
                              )}
                            </Fragment>
                          ))}
                        </ol>
                      </section>
                    );
                  }

                  return (
                    <section key={group.key} className={styles.groupBlock}>
                      {showHeading || note ? (
                        <div className={styles.groupHead}>
                          {showHeading ? (
                            <h3 className={styles.groupTitle}>{headingText}</h3>
                          ) : null}
                          {note ? <span className={styles.groupNoteInline}>{note}</span> : null}
                        </div>
                      ) : null}
                      <ol className={styles.questions}>
                        {group.items.map((item) => (
                          <Fragment key={item.questionId}>
                            {partsBefore(printGroups, placements, group.key, item.questionId).map(
                              partItem,
                            )}
                            {renderQuestion(
                              item,
                              `${format(numbering.question.get(item.questionId) ?? 0)}.`,
                              false,
                              !group.hideMarks,
                              numbering.question.get(item.questionId) ?? 1,
                            )}
                          </Fragment>
                        ))}
                      </ol>
                    </section>
                  );
                })}
              </div>
            ) : (
              <ol className={styles.questions}>
                {paper.items.map((item, index) =>
                  renderQuestion(item, `${format(index + 1)}.`, false, true, index + 1),
                )}
              </ol>
            )}

            {options.answers === "separate" && answerKeyItems.length > 0 ? (
              <section className={styles.answerKey}>
                <h2 className={styles.answerKeyTitle}>{labels.answerKey}</h2>
                <ol className={styles.answerList}>
                  {answerKeyItems.map(({ item, index }) => (
                    <AnswerEntry
                      key={`${item.questionId}-${index}`}
                      item={item}
                      index={index}
                      startNumber={numbering?.question.get(item.questionId)}
                      labels={labels}
                      format={format}
                      optionKey={optionKey}
                      bengali={bengali}
                    />
                  ))}
                </ol>
              </section>
            ) : null}
    </>
  );

  if (options.printType !== "general" || options.pagesPerSheet > 1) {
    return (
      <PrintImposition
        options={options}
        brandColor={paper.institution.brandColor}
        watermarkLabel={labels.draft}
      >
        {paperContent}
      </PrintImposition>
    );
  }

  return (
    <div className={styles.canvas}>
      <article
        className={sheetClass}
        style={
          {
            "--print-brand": paper.institution.brandColor,
            "--question-font-size": `${options.fontSize}pt`,
            "--sheet-w": `${sheetWmm}mm`,
            "--sheet-h": `${sheetHmm}mm`,
            "--sheet-pad": marginBox.css,
            "--page-content-h": `${Math.max(100, sheetHmm - 36)}mm`,
          } as CSSProperties
        }
      >
        {options.watermark ? (
          <div className={styles.watermark} aria-hidden>
            <span>{labels.draft}</span>
          </div>
        ) : null}

        <PrintFit pages={options.pages}>
          <div className={styles.content}>{paperContent}</div>
        </PrintFit>
      </article>
    </div>
  );
}
