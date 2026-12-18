"use client";

import * as React from "react";
import { VoiceButton } from "@/components/questions/voice-dictation";
import type { QuestionLanguage } from "@prisma/client";

/**
 * The teacher's heading for a question-type group. Contenteditable with plain
 * text only (voice inserts rich HTML in some paths, so read it back as text).
 */
export function PaperGroupHeading({
  value,
  placeholder,
  ariaLabel,
  onChange,
  language,
  voiceFallbackEnabled = false,
}: {
  value: string;
  placeholder: string;
  ariaLabel: string;
  onChange: (value: string) => void;
  language: QuestionLanguage;
  voiceFallbackEnabled?: boolean;
}) {
  const editorRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const editor = editorRef.current;
    if (!editor || document.activeElement === editor) return;
    if (editor.innerText !== value) editor.innerText = value;
  }, [value]);

  function sync() {
    const text = (editorRef.current?.innerText ?? "")
      .replace(/\s*\n+\s*/g, " ")
      .slice(0, 120);
    onChange(text);
  }

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1.5">
      <div className="relative min-w-0 flex-1">
        {value.trim() ? null : (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-1 right-1 flex items-center truncate text-sm font-semibold text-muted-foreground/70"
          >
            {placeholder}
          </span>
        )}
        <div
          ref={editorRef}
          role="textbox"
          aria-label={ariaLabel}
          contentEditable
          suppressContentEditableWarning
          onInput={sync}
          onBlur={sync}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              editorRef.current?.blur();
            }
          }}
          className="min-w-0 w-full overflow-hidden whitespace-nowrap bg-transparent px-1 py-0.5 text-sm font-semibold outline-none"
        />
      </div>
      <div className="shrink-0">
        <VoiceButton
          editorRef={editorRef}
          onInsert={sync}
          language={language}
          fallbackEnabled={voiceFallbackEnabled}
        />
      </div>
    </div>
  );
}
