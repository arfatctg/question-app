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
  Table,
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
  const [tableOpen, setTableOpen] = React.useState(false);
  const [tableRows, setTableRows] = React.useState(2);
  const [tableCols, setTableCols] = React.useState(5);
  const [tableHeader, setTableHeader] = React.useState(false);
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

  function insertTable() {
    const editor = editorRef.current;
    if (!editor) return;
    const rowsCount = Math.max(1, Math.min(20, Math.round(tableRows) || 2));
    const colsCount = Math.max(1, Math.min(15, Math.round(tableCols) || 2));
    const thead = tableHeader
      ? `<thead><tr>${Array.from({ length: colsCount }, () => "<th><br></th>").join("")}</tr></thead>`
      : "";
    const bodyRows = tableHeader ? Math.max(1, rowsCount - 1) : rowsCount;
    const tbody = `<tbody>${Array.from(
      { length: bodyRows },
      () => `<tr>${Array.from({ length: colsCount }, () => "<td><br></td>").join("")}</tr>`,
    ).join("")}</tbody>`;
    editor.focus();
    document.execCommand("insertHTML", false, `<table>${thead}${tbody}</table><p><br></p>`);
    sync();
    // Move cursor into the first cell of the newly inserted table if possible.
    const tables = editor.querySelectorAll("table");
    const lastTable = tables[tables.length - 1];
    const firstCell = lastTable?.querySelector("th, td");
    if (firstCell) {
      const range = document.createRange();
      range.selectNodeContents(firstCell);
      range.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
  }

  function activeTableCell(): HTMLTableCellElement | null {
    const editor = editorRef.current;
    const sel = window.getSelection();
    if (!editor || !sel || sel.rangeCount === 0) return null;
    let node: Node | null = sel.anchorNode;
    while (node && node !== editor) {
      if (node instanceof HTMLTableCellElement) return node;
      node = node.parentNode;
    }
    return null;
  }

  function mutateTable(action: "addRow" | "removeRow" | "addCol" | "removeCol" | "removeTable") {
    const cell = activeTableCell();
    if (!cell) return;
    const row = cell.parentElement as HTMLTableRowElement | null;
    const table = cell.closest("table");
    if (!row || !table) return;

    if (action === "removeTable") {
      table.remove();
      sync();
      return;
    }

    if (action === "addRow") {
      const colCount = Math.max(1, row.cells.length);
      const newRow = document.createElement("tr");
      for (let i = 0; i < colCount; i += 1) {
        const td = document.createElement("td");
        td.innerHTML = "<br>";
        newRow.appendChild(td);
      }
      if (row.parentElement?.tagName === "THEAD") {
        const tbody = table.querySelector("tbody") ?? table.appendChild(document.createElement("tbody"));
        tbody.prepend(newRow);
      } else {
        row.after(newRow);
      }
      sync();
      return;
    }

    if (action === "removeRow") {
      if (table.rows.length <= 1) {
        table.remove();
      } else {
        row.remove();
      }
      sync();
      return;
    }

    const colIndex = cell.cellIndex;
    if (action === "addCol") {
      for (const r of Array.from(table.rows)) {
        const isHead = r.parentElement?.tagName === "THEAD";
        const newCell = document.createElement(isHead ? "th" : "td");
        newCell.innerHTML = "<br>";
        const ref = r.cells[colIndex + 1] ?? null;
        r.insertBefore(newCell, ref);
      }
      sync();
      return;
    }

    if (action === "removeCol") {
      if (row.cells.length <= 1) {
        table.remove();
      } else {
        for (const r of Array.from(table.rows)) {
          r.cells[colIndex]?.remove();
        }
      }
      sync();
    }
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
          onClick={() => {
            setMathOpen((open) => !open);
            setTableOpen(false);
          }}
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
        <button
          type="button"
          title={t("Table")}
          aria-label={t("Table")}
          aria-pressed={tableOpen}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setTableOpen((open) => !open);
            setMathOpen(false);
          }}
          className={cn(
            "flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-semibold transition",
            tableOpen
              ? "bg-white text-brand shadow-2xs"
              : "text-muted-foreground hover:bg-white hover:text-foreground",
          )}
        >
          <Table className="size-3.5" />
          <span className="hidden sm:inline">{t("Table")}</span>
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
      {tableOpen ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-border/60 bg-white/60 px-2.5 py-1.5 text-xs">
          <label className="flex items-center gap-1 text-muted-foreground">
            <span>{t("Rows")}</span>
            <input
              type="number"
              min={1}
              max={20}
              value={tableRows}
              onChange={(event) => setTableRows(Number(event.target.value))}
              className="h-7 w-12 rounded-lg border border-border/70 bg-white px-1.5 text-center text-xs text-foreground"
            />
          </label>
          <span className="text-muted-foreground">×</span>
          <label className="flex items-center gap-1 text-muted-foreground">
            <span>{t("Columns")}</span>
            <input
              type="number"
              min={1}
              max={15}
              value={tableCols}
              onChange={(event) => setTableCols(Number(event.target.value))}
              className="h-7 w-12 rounded-lg border border-border/70 bg-white px-1.5 text-center text-xs text-foreground"
            />
          </label>
          <label className="flex cursor-pointer items-center gap-1 text-muted-foreground">
            <input
              type="checkbox"
              checked={tableHeader}
              onChange={(event) => setTableHeader(event.target.checked)}
              className="size-3.5 accent-brand"
            />
            <span>{t("Header row")}</span>
          </label>
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={insertTable}
            className="rounded-lg bg-primary px-2.5 py-1 font-medium text-primary-foreground transition hover:opacity-90"
          >
            {t("Insert")}
          </button>
          <span className="mx-0.5 h-4 w-px bg-border" aria-hidden />
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => mutateTable("addRow")}
            className="rounded-lg border border-border/70 bg-white px-2 py-0.5 text-foreground transition hover:border-brand/50"
          >
            + {t("Add row")}
          </button>
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => mutateTable("removeRow")}
            className="rounded-lg border border-border/70 bg-white px-2 py-0.5 text-foreground transition hover:border-brand/50"
          >
            − {t("Remove row")}
          </button>
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => mutateTable("addCol")}
            className="rounded-lg border border-border/70 bg-white px-2 py-0.5 text-foreground transition hover:border-brand/50"
          >
            + {t("Add column")}
          </button>
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => mutateTable("removeCol")}
            className="rounded-lg border border-border/70 bg-white px-2 py-0.5 text-foreground transition hover:border-brand/50"
          >
            − {t("Remove column")}
          </button>
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => mutateTable("removeTable")}
            className="rounded-lg border border-destructive/40 bg-white px-2 py-0.5 text-destructive transition hover:bg-destructive/10"
          >
            {t("Remove table")}
          </button>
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
            if (
              !editor.innerText.trim() &&
              !editor.querySelector("img, table")
            ) {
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
