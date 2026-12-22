"use client";

import * as React from "react";
import { ListOrdered, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";
import { romanOptionKey, type QuestionLanguageValue } from "@/lib/questions";

export function McqStatementsEditor({
  defaultStatements,
  defaultPrompt,
  value,
  promptValue,
  onChange,
  language,
  emitHiddenInput = true,
}: {
  defaultStatements?: readonly string[];
  defaultPrompt?: string;
  value?: string[];
  promptValue?: string;
  onChange?: (statements: string[], prompt: string) => void;
  language: QuestionLanguageValue;
  emitHiddenInput?: boolean;
}) {
  const t = useT();
  const bengali = language !== "EN";
  const isControlled = value !== undefined;

  const [internalStatements, setInternalStatements] = React.useState<string[]>(
    () => (defaultStatements?.length ? [...defaultStatements] : []),
  );
  const [internalPrompt, setInternalPrompt] = React.useState<string>(
    () => defaultPrompt ?? "",
  );

  const statements = isControlled ? value : internalStatements;
  const prompt = isControlled ? (promptValue ?? "") : internalPrompt;

  function update(nextStatements: string[], nextPrompt: string) {
    if (!isControlled) {
      setInternalStatements(nextStatements);
      setInternalPrompt(nextPrompt);
    }
    onChange?.(nextStatements, nextPrompt);
  }

  const hasStatements = statements.length > 0;
  const defaultPlaceholderPrompt = bengali
    ? "নিচের কোনটি সঠিক?"
    : "Which of the following is correct?";

  return (
    <div className="flex flex-col gap-2">
      {emitHiddenInput ? (
        <>
          <input
            type="hidden"
            name="mcqStatementsJson"
            value={JSON.stringify(statements)}
          />
          <input
            type="hidden"
            name="mcqStatementPrompt"
            value={prompt}
          />
        </>
      ) : null}

      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant={hasStatements ? "secondary" : "outline"}
          size="sm"
          onClick={() => {
            if (hasStatements) {
              update([], "");
            } else {
              update(["", "", ""], defaultPlaceholderPrompt);
            }
          }}
        >
          <ListOrdered className="size-3.5" />
          {hasStatements
            ? t("Remove child statements")
            : t("Add child statements (i, ii, iii)")}
        </Button>
      </div>

      {hasStatements ? (
        <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-surface/40 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
              {t("Child statements (i, ii, iii)")}
            </span>
            {statements.length < 6 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => update([...statements, ""], prompt)}
              >
                <Plus className="size-3" />
                {t("Add statement")}
              </Button>
            ) : null}
          </div>

          {statements.map((stmt, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <span className="w-6 shrink-0 text-right text-xs font-medium text-muted-foreground">
                {romanOptionKey(idx)}.
              </span>
              <Input
                value={stmt}
                onChange={(e) => {
                  const next = statements.map((s, i) =>
                    i === idx ? e.target.value : s,
                  );
                  update(next, prompt);
                }}
                placeholder={`${romanOptionKey(idx)}. ...`}
                className="h-8 text-sm"
              />
              {statements.length > 2 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() =>
                    update(
                      statements.filter((_, i) => i !== idx),
                      prompt,
                    )
                  }
                  aria-label={t("Remove")}
                >
                  <Trash2 className="size-3.5 text-muted-foreground" />
                </Button>
              ) : null}
            </div>
          ))}

          <Input
            value={prompt}
            onChange={(e) => update(statements, e.target.value)}
            placeholder={defaultPlaceholderPrompt}
            className="h-8 text-sm font-medium"
          />
        </div>
      ) : null}
    </div>
  );
}
