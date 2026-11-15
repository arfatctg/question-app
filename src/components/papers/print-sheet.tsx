import type { CSSProperties } from "react";
import {
  cqPartLabel,
  isCqPayload,
  isMcqPayload,
  romanOptionKey,
  sanitizeRichHtml,
  type CqPart,
  type QuestionPayload,
} from "@/lib/questions";
import type { PaperBuilderItem } from "@/lib/paper-types";
import {
  PRINT_LABELS,
  PRINT_OPTION_KEYS,
  formatPrintDuration,
  formatPrintNumber,
  type PaperPrintOptions,
} from "@/lib/pdf/print-options";
import type { PaperPrintData } from "@/lib/paper-print";
import { PrintFit } from "./print-fit";
import styles from "./print-sheet.module.css";

type PrintLabels = (typeof PRINT_LABELS)[keyof typeof PRINT_LABELS];

function Rich({ html }: { html: string }) {
  return (
    <div
      className={styles.rich}
      dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(html) }}
    />
  );
}

function partAnswer(part: CqPart, bengali: boolean) {
  const label = cqPartLabel(part.key, bengali);
  if (part.options && part.options.length >= 2) {
    const index = part.correctIndex ?? -1;
    const option = index >= 0 ? part.options[index] : undefined;
    return option
      ? { label: `(${label}) (${romanOptionKey(index)})`, html: option }
      : null;
  }
  return part.answer ? { label: `(${label})`, html: part.answer } : null;
}

function cqAnswers(payload: QuestionPayload, bengali: boolean) {
  if (!isCqPayload(payload)) return [];
  return payload.parts.flatMap((part) => {
    const answer = partAnswer(part, bengali);
    return answer ? [{ key: part.key, ...answer }] : [];
  });
}

function InlineAnswer({
  payload,
  labels,
  optionKey,
  bengali,
}: {
  payload: QuestionPayload;
  labels: PrintLabels;
  optionKey: (index: number) => string;
  bengali: boolean;
}) {
  if (isMcqPayload(payload)) {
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

  const answered = cqAnswers(payload, bengali);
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
  labels,
  format,
  optionKey,
  bengali,
}: {
  item: PaperBuilderItem;
  index: number;
  labels: PrintLabels;
  format: (value: string | number) => string;
  optionKey: (index: number) => string;
  bengali: boolean;
}) {
  const payload = item.snapshot.payload;

  if (isMcqPayload(payload)) {
    const key = optionKey(payload.correctIndex);
    const option = payload.options[payload.correctIndex];
    return (
      <li className={styles.answerItem}>
        <span className={styles.answerItemHead}>{format(index + 1)}.</span>{" "}
        <strong>{key}.</strong> {option ? <Rich html={option} /> : null}
        {payload.explanation ? (
          <div className={styles.answerInline}>
            <span className={styles.answerLabel}>{labels.explanation}</span>
            <Rich html={payload.explanation} />
          </div>
        ) : null}
      </li>
    );
  }

  const answered = cqAnswers(payload, bengali);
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
  const format = (value: string | number) =>
    formatPrintNumber(value, options.numerals);
  const optionKeys = PRINT_OPTION_KEYS[options.labels];
  const optionKey = (index: number) =>
    optionKeys[index] ?? formatPrintNumber(index + 1, options.numerals);

  const institutionName =
    (bengali && paper.institution.nameBn) || paper.institution.name;
  const examName = bengali
    ? paper.examNameBn || paper.examName
    : paper.examName;
  const className = bengali
    ? paper.classNameBn || paper.className
    : paper.className;
  const subjectName = bengali
    ? paper.subjectNameBn || paper.subjectName
    : paper.subjectName;
  const title =
    paper.paperType === "MCQ" ? labels.mcqTitle : labels.cqTitle;
  const setLabel = bengali
    ? paper.setNameBn || paper.setName
    : paper.setName || paper.setNameBn;
  const showAnswerSheet =
    options.answerSheet && paper.paperType === "MCQ";

  const answerKeyItems =
    options.answers === "separate"
      ? paper.items
          .map((item, index) => ({ item, index }))
          .filter(({ item }) => {
            const payload = item.snapshot.payload;
            if (isMcqPayload(payload)) return true;
            return cqAnswers(payload, bengali).length > 0;
          })
      : [];

  const sheetClass = [
    styles.sheet,
    options.orientation === "landscape" ? styles.landscape : "",
    options.columns > 1 ? styles[`col${options.columns}`] : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={styles.canvas}>
      <article
        className={sheetClass}
        style={
          {
            "--print-brand": paper.institution.brandColor,
          } as CSSProperties
        }
      >
        {options.watermark ? (
          <div className={styles.watermark} aria-hidden>
            <span>{labels.draft}</span>
          </div>
        ) : null}

        <PrintFit pages={options.pages}>
          <div className={styles.content}>
            <header className={styles.header}>
              <div className={styles.brandRow}>
                {paper.institution.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={paper.institution.logoUrl}
                    alt=""
                    className={styles.logo}
                  />
                ) : null}
                <div>
                  <h1 className={styles.institution}>{institutionName}</h1>
                </div>
              </div>

              <div className={styles.titleBlock}>
                {examName ? (
                  <p className={styles.examName}>{examName}</p>
                ) : null}
                <h2 className={styles.title}>{title}</h2>
                {setLabel ? (
                  <p className={styles.setName}>{setLabel}</p>
                ) : null}
                <div className={styles.meta}>
                  <span>
                    <b>{labels.class}:</b> {className}
                  </span>
                  <span>
                    <b>{labels.subject}:</b> {subjectName}
                  </span>
                  <span>
                    <b>{labels.totalMarks}:</b> {format(paper.totalMarks)}
                  </span>
                  {paper.durationMin ? (
                    <span>
                      <b>{labels.time}:</b>{" "}
                      {formatPrintDuration(
                        paper.durationMin,
                        options.labels,
                        options.numerals,
                      )}
                    </span>
                  ) : null}
                </div>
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

            <ol className={styles.questions}>
              {paper.items.map((item, index) => {
                const payload = item.snapshot.payload;
                return (
                  <li
                    key={`${item.questionId}-${index}`}
                    className={styles.question}
                  >
                    <div className={styles.questionHead}>
                      <span className={styles.number}>{format(index + 1)}.</span>
                      <div className={styles.questionBody}>
                        <Rich html={payload.stem} />

                        {isMcqPayload(payload) ? (
                          <ol className={styles.options}>
                            {payload.options.map((option, optionIndex) => (
                              <li key={optionIndex} className={styles.option}>
                                <span className={styles.optionKey}>
                                  {optionKey(optionIndex)}
                                </span>
                                <Rich html={option} />
                              </li>
                            ))}
                          </ol>
                        ) : null}

                        {isCqPayload(payload) ? (
                          <div className={styles.parts}>
                            {payload.parts.map((part) => (
                              <div key={part.key} className={styles.part}>
                                <span className={styles.partKey}>
                                  ({cqPartLabel(part.key, bengali)})
                                </span>
                                <div className={styles.partText}>
                                  <Rich html={part.text} />
                                  {part.options && part.options.length >= 2 ? (
                                    <div className={styles.partOptions}>
                                      {part.options.map(
                                        (option, optionIndex) => (
                                          <div
                                            key={optionIndex}
                                            className={styles.partOption}
                                          >
                                            <span
                                              className={styles.partOptionKey}
                                            >
                                              ({romanOptionKey(optionIndex)})
                                            </span>
                                            <Rich html={option} />
                                          </div>
                                        ),
                                      )}
                                    </div>
                                  ) : null}
                                </div>
                                <span className={styles.partMarks}>
                                  {format(part.marks)}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : null}

                        {options.answers === "inline" ? (
                          <InlineAnswer
                            payload={payload}
                            labels={labels}
                            optionKey={optionKey}
                            bengali={bengali}
                          />
                        ) : null}
                      </div>
                      <span className={styles.marks}>{format(item.marks)}</span>
                    </div>
                  </li>
                );
              })}
            </ol>

            {options.answers === "separate" && answerKeyItems.length > 0 ? (
              <section className={styles.answerKey}>
                <h2 className={styles.answerKeyTitle}>{labels.answerKey}</h2>
                <ol className={styles.answerList}>
                  {answerKeyItems.map(({ item, index }) => (
                    <AnswerEntry
                      key={`${item.questionId}-${index}`}
                      item={item}
                      index={index}
                      labels={labels}
                      format={format}
                      optionKey={optionKey}
                      bengali={bengali}
                    />
                  ))}
                </ol>
              </section>
            ) : null}
          </div>
        </PrintFit>
      </article>
    </div>
  );
}
