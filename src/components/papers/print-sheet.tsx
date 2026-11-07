import type { CSSProperties } from "react";
import {
  MCQ_OPTION_KEYS,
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
  formatPrintNumber,
  type PaperPrintOptions,
} from "@/lib/pdf/print-options";
import type { PaperPrintData } from "@/lib/paper-print";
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

function partAnswer(part: CqPart) {
  if (part.options && part.options.length >= 2) {
    const index = part.correctIndex ?? -1;
    const option = index >= 0 ? part.options[index] : undefined;
    return option
      ? { label: `(${part.key}) (${romanOptionKey(index)})`, html: option }
      : null;
  }
  return part.answer ? { label: `(${part.key})`, html: part.answer } : null;
}

function cqAnswers(payload: QuestionPayload) {
  if (!isCqPayload(payload)) return [];
  return payload.parts.flatMap((part) => {
    const answer = partAnswer(part);
    return answer ? [{ key: part.key, ...answer }] : [];
  });
}

function InlineAnswer({
  payload,
  labels,
}: {
  payload: QuestionPayload;
  labels: PrintLabels;
}) {
  if (isMcqPayload(payload)) {
    const key = MCQ_OPTION_KEYS[payload.correctIndex] ?? payload.correctIndex + 1;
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

  const answered = cqAnswers(payload);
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
}: {
  item: PaperBuilderItem;
  index: number;
  labels: PrintLabels;
  format: (value: string | number) => string;
}) {
  const payload = item.snapshot.payload;

  if (isMcqPayload(payload)) {
    const key = MCQ_OPTION_KEYS[payload.correctIndex] ?? payload.correctIndex + 1;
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

  const answered = cqAnswers(payload);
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
  const format = (value: string | number) =>
    formatPrintNumber(value, options.numerals);
  const contact = [
    paper.institution.phone,
    paper.institution.email,
    paper.institution.website,
  ]
    .filter(Boolean)
    .join(" · ");

  const answerKeyItems =
    options.answers === "separate"
      ? paper.items
          .map((item, index) => ({ item, index }))
          .filter(({ item }) => {
            const payload = item.snapshot.payload;
            if (isMcqPayload(payload)) return true;
            return cqAnswers(payload).length > 0;
          })
      : [];

  return (
    <div className={styles.canvas}>
      <article
        className={styles.sheet}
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
                <h1 className={styles.institution}>{paper.institution.name}</h1>
                {paper.institution.address ? (
                  <p className={styles.contact}>{paper.institution.address}</p>
                ) : null}
                {contact ? <p className={styles.contact}>{contact}</p> : null}
              </div>
            </div>

            <div className={styles.titleBlock}>
              {paper.examName ? (
                <p className={styles.examName}>{paper.examName}</p>
              ) : null}
              <h2 className={styles.title}>{paper.title}</h2>
              <div className={styles.meta}>
                <span>
                  <b>{labels.class}:</b> {paper.className}
                </span>
                <span>
                  <b>{labels.subject}:</b> {paper.subjectName}
                </span>
                <span>
                  <b>{labels.totalMarks}:</b> {format(paper.totalMarks)}
                </span>
                {paper.durationMin ? (
                  <span>
                    <b>{labels.time}:</b> {format(paper.durationMin)}{" "}
                    {labels.minutes}
                  </span>
                ) : null}
              </div>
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
                <li key={`${item.questionId}-${index}`} className={styles.question}>
                  <div className={styles.questionHead}>
                    <span className={styles.number}>{format(index + 1)}.</span>
                    <div className={styles.questionBody}>
                      <Rich html={payload.stem} />

                      {isMcqPayload(payload) ? (
                        <ol className={styles.options}>
                          {payload.options.map((option, optionIndex) => (
                            <li
                              key={optionIndex}
                              className={styles.option}
                            >
                              <span className={styles.optionKey}>
                                {MCQ_OPTION_KEYS[optionIndex] ??
                                  optionIndex + 1}
                                .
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
                                ({part.key})
                              </span>
                              <div className={styles.partText}>
                                <Rich html={part.text} />
                                {part.options && part.options.length >= 2 ? (
                                  <div className={styles.partOptions}>
                                    {part.options.map((option, optionIndex) => (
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
                                    ))}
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
                        <InlineAnswer payload={payload} labels={labels} />
                      ) : null}
                    </div>
                    <span className={styles.marks}>{format(item.marks)}</span>
                  </div>
                </li>
              );
            })}
          </ol>

          <footer className={styles.end}>{labels.end}</footer>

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
                  />
                ))}
              </ol>
            </section>
          ) : null}
        </div>
      </article>
    </div>
  );
}
