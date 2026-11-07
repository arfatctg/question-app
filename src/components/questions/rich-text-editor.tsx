"use client";

import * as React from "react";
import {
  Bold,
  Eraser,
  Italic,
  List,
  ListOrdered,
  Subscript,
  Superscript,
  Underline,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { sanitizeRichHtml } from "@/lib/questions";
import { VoiceButton } from "@/components/questions/voice-dictation";

const TOOLS = [
  { command: "bold", label: "Bold", icon: Bold },
  { command: "italic", label: "Italic", icon: Italic },
  { command: "underline", label: "Underline", icon: Underline },
  { command: "superscript", label: "Superscript", icon: Superscript },
  { command: "subscript", label: "Subscript", icon: Subscript },
  { command: "insertUnorderedList", label: "Bulleted list", icon: List },
  { command: "insertOrderedList", label: "Numbered list", icon: ListOrdered },
] as const;

export function RichTextEditor({
  name,
  defaultValue = "",
  placeholder = "Type here…",
  minHeight = 120,
  ariaLabel,
  voiceLanguage,
  voiceFallbackEnabled,
  onChange,
}: {
  name: string;
  defaultValue?: string;
  placeholder?: string;
  minHeight?: number;
  ariaLabel?: string;
  voiceLanguage?: "BN" | "EN" | "MIXED";
  /** Allow the server recorder when the browser has no Web Speech support. */
  voiceFallbackEnabled?: boolean;
  onChange?: (html: string) => void;
}) {
  const initialHtml = React.useMemo(
    () => sanitizeRichHtml(defaultValue),
    [defaultValue],
  );
  const [html, setHtml] = React.useState(initialHtml);
  const editorRef = React.useRef<HTMLDivElement>(null);

  // React re-applies dangerouslySetInnerHTML on a contenteditable host each
  // time it renders, which erased every keystroke from the visible editor.
  // Write the starting HTML once, and again only when the default changes.
  React.useEffect(() => {
    const editor = editorRef.current;
    if (!editor || editor.innerHTML === initialHtml) return;
    editor.innerHTML = initialHtml;
    setHtml(initialHtml);
  }, [initialHtml]);

  function sync() {
    const editor = editorRef.current;
    if (!editor) return;
    setHtml(editor.innerHTML);
    onChange?.(editor.innerHTML);
  }

  function run(command: string) {
    editorRef.current?.focus();
    document.execCommand(command, false);
    sync();
  }

  return (
    <div className="rounded-3xl border border-transparent bg-surface transition focus-within:border-border focus-within:bg-white focus-within:ring-2 focus-within:ring-ring/25">
      <input type="hidden" name={name} value={html} />
      <div className="flex flex-wrap items-center gap-0.5 border-b border-border/60 px-2 py-1.5">
        {TOOLS.map((tool) => (
          <button
            key={tool.command}
            type="button"
            title={tool.label}
            aria-label={tool.label}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => run(tool.command)}
            className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition hover:bg-white hover:text-foreground"
          >
            <tool.icon className="size-4" />
          </button>
        ))}
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        <button
          type="button"
          title="Clear formatting"
          aria-label="Clear formatting"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => run("removeFormat")}
          className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition hover:bg-white hover:text-foreground"
        >
          <Eraser className="size-4" />
        </button>
        <VoiceButton
          editorRef={editorRef}
          onInsert={sync}
          language={voiceLanguage}
          fallbackEnabled={voiceFallbackEnabled}
        />
      </div>

      <div
        ref={editorRef}
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel ?? placeholder}
        contentEditable
        suppressContentEditableWarning
        data-placeholder={placeholder}
        onInput={sync}
        onBlur={() => {
          const editor = editorRef.current;
          if (editor && !editor.innerText.trim()) editor.innerHTML = "";
          sync();
        }}
        onPaste={(event) => {
          const pasted = event.clipboardData.getData("text/html");
          if (!pasted) return;
          event.preventDefault();
          document.execCommand("insertHTML", false, sanitizeRichHtml(pasted));
          sync();
        }}
        className={cn(
          "rich-editor rich-text w-full overflow-y-auto px-4 py-3 text-sm outline-none",
        )}
        style={{ minHeight }}
      />
    </div>
  );
}
