"use client";

import { Badge } from "@/components/ui/badge";
import { useT } from "@/i18n/client";
import {
  cqPartLabel,
  isCqPayload,
  isMcqPayload,
  MCQ_OPTION_KEYS,
  romanOptionKey,
  sanitizeRichHtml,
  type QuestionLanguageValue,
  type QuestionPayload,
} from "@/lib/questions";
import { cn } from "@/lib/utils";

function Rich({ html, className }: { html: string; className?: string }) {
  return (
    <div
      className={cn("rich-text", className)}
      dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(html) }}
    />
  );
}

export function QuestionBody({
  payload,
  showAnswers = false,
  language = "EN",
  className,
}: {
  payload: QuestionPayload;
  showAnswers?: boolean;
  /** Bengali and mixed questions number their CQ parts (ক), (খ), (গ) … */
  language?: QuestionLanguageValue;
  className?: string;
}) {
  const t = useT();
  const bengali = language !== "EN";

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      <Rich html={payload.stem} className="text-base leading-relaxed" />

      {isMcqPayload(payload) ? (
        <ol className="flex flex-col gap-2">
          {payload.options.map((option, index) => {
            const correct = index === payload.correctIndex;
            return (
              <li
                key={index}
                className={cn(
                  "flex items-start gap-3 rounded-2xl px-3 py-2 text-sm",
                  showAnswers && correct
                    ? "bg-brand-50 text-brand-800"
                    : "bg-surface/70",
                )}
              >
                <span className="mt-0.5 font-medium text-muted-foreground">
                  {MCQ_OPTION_KEYS[index] ?? index + 1}.
                </span>
                <Rich html={option} className="min-w-0 flex-1" />
                {showAnswers && correct ? (
                  <Badge variant="success">{t("Correct")}</Badge>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : null}

      {isCqPayload(payload) ? (
        <div className="flex flex-col gap-3">
          {payload.parts.map((part) => (
            <div key={part.key} className="rounded-2xl bg-surface/70 px-3 py-2">
              <div className="flex items-start gap-3 text-sm">
                <span className="font-medium text-muted-foreground">
                  ({cqPartLabel(part.key, bengali)})
                </span>
                <Rich html={part.text} className="min-w-0 flex-1" />
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {t.plural(part.marks, {
                    one: "{count} mark",
                    other: "{count} marks",
                  })}
                </span>
              </div>
              {part.options && part.options.length >= 2 ? (
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 pl-7 text-sm">
                  {part.options.map((option, index) => {
                    const correct =
                      showAnswers && index === (part.correctIndex ?? -1);
                    return (
                      <div
                        key={index}
                        className={cn(
                          "flex items-start gap-1.5 rounded-xl px-2 py-0.5",
                          correct
                            ? "bg-brand-50 font-medium text-brand-800"
                            : "",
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
            </div>
          ))}
        </div>
      ) : null}

      {showAnswers && isMcqPayload(payload) && payload.explanation ? (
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
