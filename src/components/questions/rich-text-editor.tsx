"use client";

import * as React from "react";
import {
  Bold,
  Eraser,
  ImagePlus,
  Italic,
  List,
  ListOrdered,
  Loader2,
  Subscript,
  Superscript,
  Underline,
} from "lucide-react";
import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils";
import { groupRichImages, sanitizeRichHtml } from "@/lib/questions";
import { VoiceButton } from "@/components/questions/voice-dictation";
import {
  MATH_TOOLBAR_ITEMS,
  mathHtmlToSource,
  renderMathInHtml,
} from "@/lib/math";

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
  placeholder,
  minHeight = 120,
  ariaLabel,
  voiceLanguage,
  voiceFallbackEnabled,
  sanitize = sanitizeRichHtml,
  imageUpload,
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
  /** Book pages keep headings, tables and pictures; questions do not. */
  sanitize?: (html: string) => string;
  /** Uploads one image and resolves to the URL to insert. */
  imageUpload?: (file: File) => Promise<string>;
  onChange?: (html: string) => void;
}) {
  const t = useT();
  const placeholderText = placeholder ?? t("Type here…");
  const initialSource = React.useMemo(
    () => groupRichImages(sanitize(defaultValue)),
    [sanitize, defaultValue],
  );
  const initialVisual = React.useMemo(
    () => renderMathInHtml(initialSource),
    [initialSource],
  );
  const [html, setHtml] = React.useState(initialSource);
  const [uploading, setUploading] = React.useState(false);
  const [uploadError, setUploadError] = React.useState("");
  const [mathOpen, setMathOpen] = React.useState(false);
  const editorRef = React.useRef<HTMLDivElement>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);

  // React re-applies dangerouslySetInnerHTML on a contenteditable host each
  // time it renders, which erased every keystroke from the visible editor.
  // Write the starting HTML once, and again only when the default changes.
  React.useEffect(() => {
    const editor = editorRef.current;
    if (!editor || mathHtmlToSource(editor.innerHTML) === initialSource) return;
    editor.innerHTML = initialVisual;
    setHtml(initialSource);
  }, [initialSource, initialVisual]);

  function sync() {
    const editor = editorRef.current;
    if (!editor) return;
    const source = mathHtmlToSource(editor.innerHTML);
    setHtml(source);
    onChange?.(source);
  }

  function exitInlineTag(tagNames: string[]) {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return false;
    let node: Node | null = sel.anchorNode;
    let targetEl: HTMLElement | null = null;
    while (node && node !== editorRef.current) {
      if (
        node instanceof HTMLElement &&
        tagNames.includes(node.tagName.toLowerCase())
      ) {
        targetEl = node;
        break;
      }
      node = node.parentNode;
    }
    if (!targetEl || !targetEl.parentNode) return false;

    const spacer = document.createTextNode("\u200B");
    if (targetEl.nextSibling) {
      targetEl.parentNode.insertBefore(spacer, targetEl.nextSibling);
    } else {
      targetEl.parentNode.appendChild(spacer);
    }
    const range = document.createRange();
    range.setStart(spacer, 1);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    sync();
    return true;
  }

  function run(command: string) {
    editorRef.current?.focus();
    if (
      (command === "superscript" || command === "subscript") &&
      document.queryCommandState(command) &&
      exitInlineTag([command === "superscript" ? "sup" : "sub"])
    ) {
      return;
    }
    document.execCommand(command, false);
    sync();
  }

  function insertMath(snippet: string) {
    editorRef.current?.focus();
    const visual = renderMathInHtml(snippet);
    if (visual === snippet) {
      document.execCommand("insertText", false, snippet);
      sync();
      return;
    }

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) {
      document.execCommand("insertHTML", false, `${visual}\u200B`);
      sync();
      return;
    }

    const range = sel.getRangeAt(0);
    range.deleteContents();
    const temp = document.createElement("div");
    temp.innerHTML = visual;
    const frag = document.createDocumentFragment();
    let lastNode: Node | null = null;
    while (temp.firstChild) {
      lastNode = frag.appendChild(temp.firstChild);
    }
    const spacer = document.createTextNode("\u200B");
    frag.appendChild(spacer);
    range.insertNode(frag);

    const nextRange = document.createRange();
    if (lastNode) {
      nextRange.setStart(spacer, 1);
      nextRange.collapse(true);
    }
    sel.removeAllRanges();
    sel.addRange(nextRange);
    sync();
  }

  async function upload(file: File) {
    if (!imageUpload) return;
    setUploadError("");
    setUploading(true);
    try {
      const url = await imageUpload(file);
      editorRef.current?.focus();
      document.execCommand(
        "insertHTML",
        false,
        `<figure><img src="${url}" alt=""></figure>`,
      );
      sync();
    } catch (error) {
      setUploadError(
        error instanceof Error
          ? error.message
          : t("The image could not be uploaded."),
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="rounded-3xl border border-transparent bg-surface transition focus-within:border-border focus-within:bg-white focus-within:ring-2 focus-within:ring-ring/25">
      <input type="hidden" name={name} value={html} />
      <div className="flex flex-wrap items-center gap-0.5 border-b border-border/60 px-2 py-1.5">
        {TOOLS.map((tool) => (
          <button
            key={tool.command}
            type="button"
            title={t.text(tool.label)}
            aria-label={t.text(tool.label)}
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
          title={t("Clear formatting")}
          aria-label={t("Clear formatting")}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => run("removeFormat")}
          className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition hover:bg-white hover:text-foreground"
        >
          <Eraser className="size-4" />
        </button>
        <button
          type="button"
          title={t("Math")}
          aria-label={t("Math")}
          aria-pressed={mathOpen}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setMathOpen((open) => !open)}
          className={cn(
            "flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-semibold transition",
            mathOpen
              ? "bg-white text-brand shadow-2xs"
              : "text-muted-foreground hover:bg-white hover:text-foreground",
          )}
        >
          <span>Σ</span>
          <span className="hidden sm:inline">{t("Math")}</span>
        </button>
        <VoiceButton
          editorRef={editorRef}
          onInsert={sync}
          language={voiceLanguage}
          fallbackEnabled={voiceFallbackEnabled}
        />
        {imageUpload ? (
          <>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void upload(file);
              }}
            />
            <button
              type="button"
              title={t("Insert image")}
              aria-label={t("Insert image")}
              disabled={uploading}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => fileRef.current?.click()}
              className="flex size-8 items-center justify-center rounded-full text-muted-foreground transition hover:bg-white hover:text-foreground disabled:opacity-60"
            >
              {uploading ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ImagePlus className="size-4" />
              )}
            </button>
          </>
        ) : null}
      </div>
      {mathOpen ? (
        <div className="flex flex-wrap items-center gap-1 border-b border-border/60 bg-white/60 px-2.5 py-1.5">
          {MATH_TOOLBAR_ITEMS.map((item) => (
            <button
              key={item.label}
              type="button"
              title={`${item.label}: ${item.snippet}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => insertMath(item.snippet)}
              className="rounded-lg border border-border/70 bg-white px-2 py-0.5 text-xs font-medium text-foreground transition hover:border-brand/50 hover:text-brand"
            >
              {item.short}
            </button>
          ))}
        </div>
      ) : null}
      {uploadError ? (
        <p className="px-4 pt-2 text-xs text-destructive">{uploadError}</p>
      ) : null}

      <div
        ref={editorRef}
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel ?? placeholderText}
        contentEditable
        suppressContentEditableWarning
        data-placeholder={placeholderText}
        onInput={sync}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") {
            const sel = window.getSelection();
            if (sel && sel.isCollapsed && sel.anchorNode?.nodeType === Node.TEXT_NODE) {
              const text = sel.anchorNode.textContent ?? "";
              if (sel.anchorOffset >= text.length) {
                const parent = sel.anchorNode.parentElement;
                if (
                  parent &&
                  (parent.tagName === "SUP" || parent.tagName === "SUB") &&
                  !sel.anchorNode.nextSibling
                ) {
                  event.preventDefault();
                  exitInlineTag(["sup", "sub"]);
                }
              }
            }
          }
        }}
        onBlur={() => {
          const editor = editorRef.current;
          if (editor) {
            if (!editor.innerText.trim()) {
              editor.innerHTML = "";
            } else {
              const rendered = renderMathInHtml(editor.innerHTML);
              if (rendered !== editor.innerHTML) {
                editor.innerHTML = rendered;
              }
            }
          }
          sync();
        }}
        onPaste={(event) => {
          const pasted = event.clipboardData.getData("text/html");
          if (!pasted) return;
          event.preventDefault();
          document.execCommand(
            "insertHTML",
            false,
            renderMathInHtml(groupRichImages(sanitize(pasted))),
          );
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
