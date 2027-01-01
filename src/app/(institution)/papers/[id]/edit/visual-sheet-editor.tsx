"use client";

import * as React from "react";
import { Pencil, Settings2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/client";
import { toBengaliDigits } from "@/lib/pdf/print-options";
import {
  cqPartLabel,
  groupRichImages,
  isCqPayload,
  isGroupPayload,
  isMcqPayload,
  romanOptionKey,
  sanitizeRichHtml,
  hasVisibleHtml,
  stripHtml,
  type QuestionPayload,
} from "@/lib/questions";
import {
  GAP_FILL_WORDS_COUNT,
  groupKindDef,
  isWordBoxKey,
  PARTS_OF_SENTENCES_KEY,
  sectionInstruction,
  sectionMarks,
  wordBoxEntries,
} from "@/lib/group-kinds";
import {
  gapFillInstruction,
  gapFillMarksFormula,
  groupHeading,
  groupMarksFormula,
  groupMetaLine,
  groupPickNote,
  isGapFillGroup,
  isGroupBlock,
  isGroupedGroup,
  inlineItemHtml,
  isMatchingColumnsGroup,
  isPartGroup,
  isPassageGroup,
  isPunctuationGroup,
  isSentenceOrderGroup,
  isTableCompletionGroup,
  matchingColumnHeadings,
  matchingColumnsInstruction,
  matchingCompleteRows,
  partsBefore,
  partsOfSentencesInstruction,
  PASSAGE_INSTRUCTION,
  sentenceOrderInstruction,
  sentenceOrderLabel,
  tableCompletionInstruction,
  groupNumbering,
  type PaperGroup,
  type PartPlacement,
} from "@/lib/paper-groups";
import type { PaperBuilderItem } from "@/lib/paper-types";
import { cn } from "@/lib/utils";

function EditableHtml({
  html,
  editable,
  onCommit,
  className,
  inline = false,
}: {
  html: string;
  editable: boolean;
  onCommit: (nextHtml: string) => void;
  className?: string;
  inline?: boolean;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const safe = React.useMemo(
    () => groupRichImages(sanitizeRichHtml(html)),
    [html],
  );

  React.useEffect(() => {
    const el = ref.current;
    if (!el || document.activeElement === el) return;
    if (el.innerHTML !== safe) el.innerHTML = safe;
  }, [safe]);

  function handleBlur() {
    const el = ref.current;
    if (!el || !editable) return;
    const next = sanitizeRichHtml(el.innerHTML);
    if (next !== sanitizeRichHtml(html)) {
      onCommit(next);
    }
  }

  return (
    <div
      ref={ref}
      contentEditable={editable}
      suppressContentEditableWarning
      onBlur={handleBlur}
      className={cn(
        inline ? "inline [&_p]:inline [&_p]:m-0" : "[&_p]:m-0",
        editable &&
          "rounded px-0.5 transition-colors focus:bg-brand/5 focus:outline-2 focus:outline-brand",
        className,
      )}
    />
  );
}

export function VisualSheetEditor({
  paperTitle,
  examName,
  className,
  subjectName,
  totalMarks,
  groups,
  numbering,
  placements,
  bengali,
  editable,
  onChangeTitle,
  onUpdatePayload,
  onOpenQuestionModal,
  onRemoveQuestion,
  onOpenGroupSettings,
  onOpenPartSettings,
}: {
  paperTitle: string;
  examName: string | null;
  className: string;
  subjectName: string;
  totalMarks: number;
  groups: PaperGroup[];
  numbering: ReturnType<typeof groupNumbering>;
  placements: Map<string, PartPlacement>;
  bengali: boolean;
  editable: boolean;
  onChangeTitle: (next: string) => void;
  onUpdatePayload: (questionId: string, payload: QuestionPayload) => void;
  onOpenQuestionModal: (questionId: string) => void;
  onRemoveQuestion: (questionId: string) => void;
  onOpenGroupSettings: (groupKey: string) => void;
  onOpenPartSettings: (partKey: string) => void;
}) {
  const t = useT();
  const format = (value: number | string) =>
    bengali ? toBengaliDigits(value) : String(value);

  function execFmt(cmd: "bold" | "italic" | "underline") {
    document.execCommand(cmd);
  }

  const partBanner = (group: PaperGroup) => {
    const filled = group.partBackground !== false;
    const bold = group.partBold !== false;
    const align = group.partAlign ?? "left";
    return (
      <button
        type="button"
        onClick={() => editable && onOpenPartSettings(group.key)}
        className={cn(
          "w-full rounded-md border px-3 py-1.5 text-sm transition",
          bold ? "font-bold" : "font-normal",
          filled
            ? "border-neutral-900 bg-neutral-900 text-white"
            : "border-border bg-surface text-foreground",
          align === "center"
            ? "text-center"
            : align === "right"
              ? "text-right"
              : "text-left",
          editable && "cursor-pointer hover:opacity-90",
        )}
      >
        {group.title.trim() || t("Part title")}
      </button>
    );
  };

  const renderQuestion = (
    item: PaperBuilderItem,
    label: string,
    showMarks = true,
  ) => {
    const payload = item.snapshot.payload;
    const isCq = isCqPayload(payload);
    const isMcq = isMcqPayload(payload);
    const isGroup = isGroupPayload(payload);
    const gapFillPassage =
      isCq && stripHtml(payload.passage ?? "") ? (payload.passage ?? "") : "";
    const tableCompletion = isCq ? payload.tableCompletion : undefined;
    const matchingColumns = isCq ? payload.matchingColumns : undefined;
    const sentenceOrder = isCq ? payload.sentenceOrder : undefined;
    const isPartsOfSentences =
      item.snapshot.questionTypeKey?.trim().toLowerCase() ===
      PARTS_OF_SENTENCES_KEY;
    const matchingRows = matchingColumns?.rows ?? [];
    const matchingColumnCount = matchingRows[0]?.length ?? 0;
    const isWordBox = isWordBoxKey(item.snapshot.questionTypeKey);
    const punctuationGroup = isPunctuationGroup(
      item.snapshot.questionTypeKey ?? "",
    );
    const gapCount = matchingColumns
      ? (isPartsOfSentences
          ? matchingCompleteRows(matchingRows).length
          : matchingRows.length)
      : tableCompletion
        ? [...(tableCompletion.topRows ?? []), ...tableCompletion.rows].reduce(
            (sum, row) => sum + row.filter((c) => c.gap).length,
            0,
          )
        : sentenceOrder
          ? sentenceOrder.sentences.length
          : isCq
            ? isWordBox
              ? GAP_FILL_WORDS_COUNT
              : (payload.gapAnswers?.length ?? 0)
            : 0;
    const hasTitleBlock = Boolean(
      gapFillPassage ||
        tableCompletion ||
        matchingColumns ||
        sentenceOrder ||
        punctuationGroup ||
        isGapFillGroup(item.snapshot.questionTypeKey ?? ""),
    );
    const writtenPart =
      isCq &&
      payload.parts.length === 1 &&
      !hasVisibleHtml(payload.stem) &&
      hasVisibleHtml(payload.parts[0].text)
        ? payload.parts[0]
        : null;

    return (
      <div
        key={`${item.questionId}-${label}`}
        className="group/q relative flex items-start gap-2 rounded-xl px-2 py-1.5 transition-colors hover:bg-surface/60"
      >
        <span className="min-w-[24px] shrink-0 text-sm font-semibold tabular-nums">
          {label}
        </span>

        <div className="min-w-0 flex-1 space-y-2 text-sm leading-relaxed">
          {isGroup ? (
            <div className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 font-semibold">
                <span>{sectionInstruction(payload, bengali)}</span>
                <span className="shrink-0 text-xs font-bold tabular-nums">
                  {format(payload.perItemMarks)}×{format(payload.items.length)}=
                  {format(sectionMarks(payload))}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                {payload.items.length} {t("Items")} · {groupKindDef(payload.groupKind)?.label ?? payload.groupKind}
              </p>
            </div>
          ) : (
            <>
              {hasTitleBlock ? (
                <div className="flex items-start justify-between gap-3">
                  <p className="flex-1 text-sm font-medium">
                    {isPartsOfSentences
                      ? partsOfSentencesInstruction(
                          matchingCompleteRows(matchingRows).length,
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
                            ? sentenceOrderInstruction(
                                item.snapshot.language !== "EN",
                              )
                            : gapFillInstruction(
                                item.snapshot.questionTypeKey,
                                bengali,
                              )}
                  </p>
                  {showMarks ? (
                    <span className="shrink-0 text-xs font-bold tabular-nums">
                      {punctuationGroup
                        ? format(item.marks)
                        : gapFillMarksFormula(item.marks, gapCount, format)}
                    </span>
                  ) : null}
                </div>
              ) : null}

              {gapFillPassage && isCq ? (
                isWordBox ? (
                  <table className="w-full border-collapse text-center text-xs">
                    <tbody>
                      <tr>
                        {wordBoxEntries(stripHtml(gapFillPassage)).map(
                          (word, idx) => (
                            <td
                              key={idx}
                              className="border border-neutral-800 px-2 py-1"
                            >
                              {word}
                            </td>
                          ),
                        )}
                      </tr>
                    </tbody>
                  </table>
                ) : (
                  <div className="border border-neutral-800 bg-surface/30 p-2.5 text-sm">
                    <EditableHtml
                      html={gapFillPassage}
                      editable={editable}
                      onCommit={(nextHtml) =>
                        onUpdatePayload(item.questionId, {
                          ...payload,
                          passage: nextHtml,
                        })
                      }
                    />
                  </div>
                )
              ) : null}

              {tableCompletion && isCq ? (
                <div className="space-y-1.5">
                  {tableCompletion.caption?.trim() ? (
                    <p className="text-center text-sm font-bold">
                      ({tableCompletion.caption})
                    </p>
                  ) : null}
                  <table className="w-full table-fixed border-collapse text-xs">
                    <thead>
                      {tableCompletion.topRows?.map((row, rowIndex) => (
                        <tr key={`top-${rowIndex}`}>
                          {row.map((cell, cellIndex) => (
                            <td
                              key={cellIndex}
                              colSpan={cell.colSpan ?? 1}
                              className="border border-neutral-800 px-2 py-1.5 font-semibold"
                            >
                              <EditableHtml
                                html={cell.text}
                                editable={editable}
                                inline
                                onCommit={(nextHtml) => {
                                  const nextTopRows =
                                    tableCompletion.topRows?.map((r, rIdx) =>
                                      rIdx === rowIndex
                                        ? r.map((c, cIdx) =>
                                            cIdx === cellIndex
                                              ? { ...c, text: nextHtml }
                                              : c,
                                          )
                                        : r,
                                    );
                                  onUpdatePayload(item.questionId, {
                                    ...payload,
                                    tableCompletion: {
                                      ...tableCompletion,
                                      topRows: nextTopRows,
                                    },
                                  });
                                }}
                              />
                            </td>
                          ))}
                        </tr>
                      ))}
                      <tr>
                        {tableCompletion.columns.map((col, colIdx) => (
                          <th
                            key={colIdx}
                            className="border border-neutral-800 bg-surface/50 px-2 py-1.5 text-center font-bold"
                          >
                            <EditableHtml
                              html={col}
                              editable={editable}
                              inline
                              onCommit={(nextHtml) => {
                                const nextCols = tableCompletion.columns.map(
                                  (c, idx) => (idx === colIdx ? nextHtml : c),
                                );
                                onUpdatePayload(item.questionId, {
                                  ...payload,
                                  tableCompletion: {
                                    ...tableCompletion,
                                    columns: nextCols,
                                  },
                                });
                              }}
                            />
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {tableCompletion.rows.map((row, rowIndex) => (
                        <tr key={rowIndex}>
                          {row.map((cell, cellIndex) => (
                            <td
                              key={cellIndex}
                              colSpan={cell.colSpan ?? 1}
                              className="border border-neutral-800 px-2 py-1.5 align-top"
                            >
                              <EditableHtml
                                html={cell.text}
                                editable={editable}
                                inline
                                onCommit={(nextHtml) => {
                                  const nextRows = tableCompletion.rows.map(
                                    (r, rIdx) =>
                                      rIdx === rowIndex
                                        ? r.map((c, cIdx) =>
                                            cIdx === cellIndex
                                              ? { ...c, text: nextHtml }
                                              : c,
                                          )
                                        : r,
                                  );
                                  onUpdatePayload(item.questionId, {
                                    ...payload,
                                    tableCompletion: {
                                      ...tableCompletion,
                                      rows: nextRows,
                                    },
                                  });
                                }}
                              />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}

              {matchingColumns && isCq ? (
                <table className="w-full table-fixed border-collapse text-xs">
                  {isPartsOfSentences ? null : (
                    <thead>
                      <tr>
                        {matchingColumnHeadings(
                          item.snapshot.language !== "EN",
                          matchingColumnCount,
                        ).map((heading, hIdx) => (
                          <th
                            key={hIdx}
                            className="border border-neutral-800 bg-surface/50 px-2 py-1.5 text-center font-bold"
                          >
                            {heading}
                          </th>
                        ))}
                      </tr>
                    </thead>
                  )}
                  <tbody>
                    {matchingRows.map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        {row.map((cell, colIndex) => (
                          <td
                            key={colIndex}
                            className="border border-neutral-800 px-2 py-1.5 align-top"
                          >
                            <EditableHtml
                              html={cell}
                              editable={editable}
                              inline
                              onCommit={(nextHtml) => {
                                const nextRows = matchingRows.map((r, rIdx) =>
                                  rIdx === rowIndex
                                    ? r.map((c, cIdx) =>
                                        cIdx === colIndex ? nextHtml : c,
                                      )
                                    : r,
                                );
                                onUpdatePayload(item.questionId, {
                                  ...payload,
                                  matchingColumns: {
                                    ...matchingColumns,
                                    rows: nextRows,
                                  },
                                });
                              }}
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}

              {sentenceOrder && isCq ? (
                <ol className="space-y-1">
                  {sentenceOrder.sentences.map((sentence, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="font-semibold">
                        {sentenceOrderLabel(idx)}
                      </span>
                      <EditableHtml
                        html={sentence}
                        editable={editable}
                        className="flex-1"
                        onCommit={(nextHtml) => {
                          const nextSentences = sentenceOrder.sentences.map(
                            (s, sIdx) => (sIdx === idx ? nextHtml : s),
                          );
                          onUpdatePayload(item.questionId, {
                            ...payload,
                            sentenceOrder: {
                              ...sentenceOrder,
                              sentences: nextSentences,
                            },
                          });
                        }}
                      />
                    </li>
                  ))}
                </ol>
              ) : null}

              {hasVisibleHtml(payload.stem) ? (
                <EditableHtml
                  html={payload.stem ?? ""}
                  editable={editable}
                  onCommit={(nextHtml) =>
                    onUpdatePayload(item.questionId, {
                      ...payload,
                      stem: nextHtml,
                    })
                  }
                />
              ) : null}

              {isMcq ? (
                <ol className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
                  {payload.options.map((option, optionIdx) => (
                    <li key={optionIdx} className="flex items-baseline gap-1.5">
                      <span className="text-xs font-semibold">
                        ({bengali
                          ? ["ক", "খ", "গ", "ঘ"][optionIdx] ?? optionIdx + 1
                          : String.fromCharCode(65 + optionIdx)}
                        )
                      </span>
                      <EditableHtml
                        html={option}
                        editable={editable}
                        className="flex-1"
                        onCommit={(nextHtml) => {
                          const nextOptions = payload.options.map((o, oIdx) =>
                            oIdx === optionIdx ? nextHtml : o,
                          );
                          onUpdatePayload(item.questionId, {
                            ...payload,
                            options: nextOptions,
                          });
                        }}
                      />
                    </li>
                  ))}
                </ol>
              ) : null}

              {isCq && payload.parts.length > 0 ? (
                <div className="space-y-1">
                  {payload.parts.map((part) => {
                    const written = writtenPart?.key === part.key;
                    return (
                      <div key={part.key} className="flex items-start gap-2">
                        {written ? null : (
                          <span className="min-w-[24px] shrink-0 font-semibold">
                            ({cqPartLabel(part.key, bengali)})
                          </span>
                        )}
                        <div className="min-w-0 flex-1 space-y-1">
                          <EditableHtml
                            html={part.text}
                            editable={editable}
                            onCommit={(nextHtml) => {
                              const nextParts = payload.parts.map((p) =>
                                p.key === part.key
                                  ? { ...p, text: nextHtml }
                                  : p,
                              );
                              onUpdatePayload(item.questionId, {
                                ...payload,
                                parts: nextParts,
                              });
                            }}
                          />
                          {part.options && part.options.length >= 2 ? (
                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                              {part.options.map((opt, optIdx) => (
                                <span key={optIdx} className="flex gap-1">
                                  <span className="font-semibold">
                                    ({romanOptionKey(optIdx)})
                                  </span>
                                  <span>{stripHtml(opt)}</span>
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                        {showMarks && !punctuationGroup ? (
                          <span className="shrink-0 text-xs font-bold tabular-nums">
                            {format(written ? item.marks : part.marks)}
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </>
          )}
        </div>

        {editable ? (
          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/q:opacity-100 focus-within:opacity-100">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("Edit question")}
              onClick={() => onOpenQuestionModal(item.questionId)}
            >
              <Pencil className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("Remove")}
              onClick={() => onRemoveQuestion(item.questionId)}
            >
              <Trash2 className="size-3.5 text-destructive" />
            </Button>
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {editable ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-brand/30 bg-white px-4 py-2 shadow-2xs">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="mr-1 font-bold text-brand">
              {t("Visual Editor")}:
            </span>
            <button
              type="button"
              onMouseDown={(event) => {
                event.preventDefault();
                execFmt("bold");
              }}
              className="rounded-lg border border-border px-2.5 py-1 font-bold hover:bg-surface"
            >
              B
            </button>
            <button
              type="button"
              onMouseDown={(event) => {
                event.preventDefault();
                execFmt("italic");
              }}
              className="rounded-lg border border-border px-2.5 py-1 italic hover:bg-surface"
            >
              I
            </button>
            <button
              type="button"
              onMouseDown={(event) => {
                event.preventDefault();
                execFmt("underline");
              }}
              className="rounded-lg border border-border px-2.5 py-1 underline hover:bg-surface"
            >
              U
            </button>
          </div>
          <span className="text-[11px] text-muted-foreground">
            {t("Click any text or table cell to edit directly")}
          </span>
        </div>
      ) : null}

      <div className="space-y-5 rounded-2xl border border-border bg-white p-6 shadow-xs md:p-8">
        <div className="space-y-1 border-b border-border pb-4 text-center">
          {examName ? (
            <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              {examName}
            </p>
          ) : null}
          {editable ? (
            <input
              type="text"
              value={paperTitle}
              onChange={(event) => onChangeTitle(event.target.value)}
              aria-label={t("Paper title")}
              className="w-full bg-transparent text-center text-lg font-bold text-brand outline-none focus:rounded focus:bg-brand/5"
            />
          ) : (
            <h2 className="text-lg font-bold text-brand">{paperTitle}</h2>
          )}
          <p className="text-sm font-semibold">
            {className} · {subjectName}
          </p>
          <div className="flex justify-end pt-1">
            <span className="border-b border-brand pb-0.5 text-xs font-bold">
              {t("Full marks")}— {format(totalMarks)}
            </span>
          </div>
        </div>

        <div className="space-y-4">
          {groups.map((group) => {
            if (isPartGroup(group.key)) {
              if (placements.has(group.key)) return null;
              return <div key={group.key}>{partBanner(group)}</div>;
            }

            if (isPassageGroup(group.key)) {
              const instruction =
                group.instruction.trim() || PASSAGE_INSTRUCTION;
              return (
                <section key={group.key} className="space-y-2">
                  {group.items.map((item) => {
                    const payload = item.snapshot.payload;
                    const stem = isCqPayload(payload) ? (payload.stem ?? "") : "";
                    return (
                      <React.Fragment key={item.questionId}>
                        {partsBefore(
                          groups,
                          placements,
                          group.key,
                          item.questionId,
                        ).map((part) => (
                          <div key={part.key}>{partBanner(part)}</div>
                        ))}
                        <div className="group/q relative space-y-1 rounded-xl px-2 py-1.5 hover:bg-surface/60">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-bold">{instruction}</p>
                            {editable ? (
                              <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover/q:opacity-100">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label={t("Edit question")}
                                  onClick={() =>
                                    onOpenQuestionModal(item.questionId)
                                  }
                                >
                                  <Pencil className="size-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label={t("Remove")}
                                  onClick={() =>
                                    onRemoveQuestion(item.questionId)
                                  }
                                >
                                  <Trash2 className="size-3.5 text-destructive" />
                                </Button>
                              </div>
                            ) : null}
                          </div>
                          {isCqPayload(payload) ? (
                            <EditableHtml
                              html={stem}
                              editable={editable}
                              className="text-sm leading-relaxed"
                              onCommit={(nextHtml) =>
                                onUpdatePayload(item.questionId, {
                                  ...payload,
                                  stem: nextHtml,
                                })
                              }
                            />
                          ) : null}
                        </div>
                      </React.Fragment>
                    );
                  })}
                </section>
              );
            }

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
            const pick = showHeading
              ? groupPickNote(group, bengali, format)
              : "";
            const headingText = pick ? `${heading} ${pick}` : heading;
            const note = showHeading
              ? group.instruction.trim()
              : groupMetaLine(group, bengali, format);

            if (isGroupedGroup(group)) {
              const number = numbering.group.get(group.key) ?? 0;
              const formula = groupMarksFormula(group, format);
              return (
                <section key={group.key} className="space-y-1.5">
                  <div className="flex items-baseline gap-2">
                    <span className="font-semibold tabular-nums">
                      {format(number)}.
                    </span>
                    {showHeading ? (
                      <h3 className="text-sm font-bold">{headingText}</h3>
                    ) : null}
                    {note ? (
                      <span className="text-xs italic text-muted-foreground">
                        {note}
                      </span>
                    ) : null}
                    {formula ? (
                      <span className="ml-auto text-xs font-bold tabular-nums">
                        {formula}
                      </span>
                    ) : null}
                    {editable ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("Group settings")}
                        onClick={() => onOpenGroupSettings(group.key)}
                      >
                        <Settings2 className="size-3.5" />
                      </Button>
                    ) : null}
                  </div>
                  {group.display === "inline" ? (
                    <div className="pl-[1.7em] text-sm leading-relaxed">
                      {group.items.map((item, idx) => {
                        const payload = item.snapshot.payload;
                        const commitInline = (nextHtml: string) => {
                          if (
                            "stem" in payload &&
                            typeof payload.stem === "string" &&
                            payload.stem.trim()
                          ) {
                            onUpdatePayload(item.questionId, {
                              ...payload,
                              stem: nextHtml,
                            });
                          } else if (
                            isCqPayload(payload) &&
                            payload.parts.length > 0
                          ) {
                            onUpdatePayload(item.questionId, {
                              ...payload,
                              parts: payload.parts.map((p, pIdx) =>
                                pIdx === 0 ? { ...p, text: nextHtml } : p,
                              ),
                            });
                          } else if ("stem" in payload) {
                            onUpdatePayload(item.questionId, {
                              ...payload,
                              stem: nextHtml,
                            });
                          }
                        };

                        return (
                          <React.Fragment key={item.questionId}>
                            {partsBefore(
                              groups,
                              placements,
                              group.key,
                              item.questionId,
                            ).map((part) => (
                              <div key={part.key}>{partBanner(part)}</div>
                            ))}
                            {idx > 0 ? ", " : null}
                            <span className="group/inline inline-flex items-baseline gap-0.5 rounded px-0.5 transition-colors hover:bg-surface/70">
                              <EditableHtml
                                html={inlineItemHtml(payload)}
                                editable={editable}
                                onCommit={commitInline}
                                inline
                              />
                              {editable ? (
                                <span className="inline-flex items-center gap-0.5 opacity-0 transition-opacity group-hover/inline:opacity-100 focus-within:opacity-100">
                                  <button
                                    type="button"
                                    aria-label={t("Edit question")}
                                    onClick={() =>
                                      onOpenQuestionModal(item.questionId)
                                    }
                                    className="rounded p-0.5 text-muted-foreground hover:bg-surface hover:text-foreground"
                                  >
                                    <Pencil className="size-3" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={t("Remove")}
                                    onClick={() =>
                                      onRemoveQuestion(item.questionId)
                                    }
                                    className="rounded p-0.5 text-destructive hover:bg-destructive/10"
                                  >
                                    <Trash2 className="size-3" />
                                  </button>
                                </span>
                              ) : null}
                            </span>
                          </React.Fragment>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="space-y-1 pl-5">
                      {group.items.map((item) => (
                        <React.Fragment key={item.questionId}>
                          {partsBefore(
                            groups,
                            placements,
                            group.key,
                            item.questionId,
                          ).map((part) => (
                            <div key={part.key}>{partBanner(part)}</div>
                          ))}
                          {renderQuestion(
                            item,
                            `(${numbering.sub.get(item.questionId) ?? ""})`,
                            !group.hideMarks,
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  )}
                </section>
              );
            }

            return (
              <section key={group.key} className="space-y-1.5">
                {showHeading || note ? (
                  <div className="flex items-center justify-center gap-2">
                    {showHeading ? (
                      <h3 className="text-sm font-bold">{headingText}</h3>
                    ) : null}
                    {note ? (
                      <span className="text-xs italic text-muted-foreground">
                        {note}
                      </span>
                    ) : null}
                    {editable ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("Group settings")}
                        onClick={() => onOpenGroupSettings(group.key)}
                      >
                        <Settings2 className="size-3.5" />
                      </Button>
                    ) : null}
                  </div>
                ) : null}
                <div className="space-y-1.5">
                  {group.items.map((item) => (
                    <React.Fragment key={item.questionId}>
                      {partsBefore(
                        groups,
                        placements,
                        group.key,
                        item.questionId,
                      ).map((part) => (
                        <div key={part.key}>{partBanner(part)}</div>
                      ))}
                      {renderQuestion(
                        item,
                        `${format(numbering.question.get(item.questionId) ?? 0)}.`,
                        !group.hideMarks,
                      )}
                    </React.Fragment>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
