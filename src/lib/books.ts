import { escapeText, stripHtml } from "@/lib/questions";

const BOOK_TAGS = new Set([
  "p",
  "br",
  "strong",
  "em",
  "u",
  "ol",
  "ul",
  "li",
  "sup",
  "sub",
  "blockquote",
  "table",
  "thead",
  "tbody",
  "tr",
  "td",
  "th",
  "h2",
  "h3",
  "figure",
  "figcaption",
  "img",
]);

const BOOK_ALIASES: Record<string, string> = {
  b: "strong",
  i: "em",
  s: "u",
  strike: "u",
  del: "u",
  div: "p",
  h1: "h2",
  h4: "h3",
  h5: "h3",
  h6: "h3",
};

const BOOK_VOID = new Set(["br", "img"]);
const TAG_PATTERN = /^<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/;

/** A dense Bengali page with markup stays well under this. */
const MAX_BOOK_HTML = 60_000;
const UPLOAD_PREFIX = "/uploads/books/";
const SAFE_PATH = /^\/uploads\/books\/[A-Za-z0-9._/-]+$/;

function attribute(raw: string, name: string) {
  const match = new RegExp(
    `\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i",
  ).exec(raw);
  return match ? (match[2] ?? match[3] ?? match[4] ?? "") : "";
}

/**
 * Rebuilds an `<img>` from the two attributes a page needs. The source must be
 * a file this app stored, so a page can never point at a remote host or a data:
 * URL, and every other attribute (onerror, style) is discarded.
 */
function bookImage(raw: string) {
  const src = attribute(raw, "src");
  if (!src.startsWith(UPLOAD_PREFIX) || !SAFE_PATH.test(src) || src.includes("..")) {
    return "";
  }
  const alt = escapeText(attribute(raw, "alt")).replace(/"/g, "&quot;").slice(0, 200);
  return `<img src="${src}" alt="${alt}">`;
}

export function sanitizeBookHtml(input: string) {
  const source = input.slice(0, MAX_BOOK_HTML * 2);
  let output = "";
  let index = 0;

  while (index < source.length) {
    const nextTag = source.indexOf("<", index);
    if (nextTag === -1) {
      output += escapeText(source.slice(index));
      break;
    }

    output += escapeText(source.slice(index, nextTag));
    const match = TAG_PATTERN.exec(source.slice(nextTag));

    if (!match) {
      output += "&lt;";
      index = nextTag + 1;
      continue;
    }

    const raw = match[0];
    const closing = raw.startsWith("</");
    const name = match[1].toLowerCase();
    const canonical = BOOK_TAGS.has(name) ? name : BOOK_ALIASES[name];

    if (canonical) {
      if (canonical === "img") {
        if (!closing) output += bookImage(raw);
      } else if (BOOK_VOID.has(canonical)) {
        if (!closing) output += `<${canonical}>`;
      } else {
        output += closing ? `</${canonical}>` : `<${canonical}>`;
      }
    }

    index = nextTag + raw.length;
  }

  const cut = output.slice(0, MAX_BOOK_HTML);
  const lastClose = cut.lastIndexOf(">");
  return lastClose >= 0 ? cut.slice(0, lastClose + 1) : cut;
}

export function plainTextOf(html: string) {
  return stripHtml(html);
}

/** Frozen at report time so an old report stays readable after the page moves or goes. */
export type ReportSnapshot = {
  className: string;
  subjectName: string;
  bookTitle: string;
  version: string;
  chapterTitle: string;
  pageNumber: number | null;
  excerpt: string;
};

export function readReportSnapshot(value: unknown): ReportSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const text = (key: string) =>
    typeof record[key] === "string" ? (record[key] as string) : "";
  return {
    className: text("className"),
    subjectName: text("subjectName"),
    bookTitle: text("bookTitle"),
    version: text("version"),
    chapterTitle: text("chapterTitle"),
    pageNumber:
      typeof record.pageNumber === "number" ? record.pageNumber : null,
    excerpt: text("excerpt"),
  };
}
