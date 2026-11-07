import { sanitizeHtml, stripHtml } from "@/lib/questions";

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
]);

/** Above this a block is split, so one report never points at a whole page. */
export const MAX_BLOCK_CHARS = 8000;

export function sanitizeBookHtml(input: string) {
    return sanitizeHtml(input, BOOK_TAGS);
}

export function plainTextOf(html: string) {
    return stripHtml(html);
}

/** Frozen at report time so an old report stays readable after the block moves or goes. */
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

const INLINE_TAGS = new Set(["strong", "em", "u", "sup", "sub"]);
const TAG_PATTERN = /^<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/;

function cutAt(html: string, max: number) {
    const stack: string[] = [];
    let index = 0;
    let best = -1;
    let bestStack: string[] = [];
    let lastText = -1;

    while (index < max) {
        if (html[index] === "<") {
            const match = TAG_PATTERN.exec(html.slice(index));
            if (match) {
                const closing = match[0].startsWith("</");
                const name = match[1].toLowerCase();
                if (INLINE_TAGS.has(name)) {
                    if (closing) {
                        const at = stack.lastIndexOf(name);
                        if (at >= 0) stack.length = at;
                    } else {
                        stack.push(name);
                    }
                }
                index += match[0].length;
                continue;
            }
        }

        if (/\s/.test(html[index])) {
            best = index;
            bestStack = [...stack];
        }
        lastText = index + 1;
        index += 1;
    }

    const cut = best > 0 ? best : lastText > 0 ? lastText : max;
    return { cut, stack: best > 0 ? bestStack : [...stack] };
}

/**
 * Splits an oversized block at a word boundary, closing and reopening inline
 * tags so neither half holds unbalanced markup.
 */
export function splitBookHtml(
    html: string,
    max = MAX_BLOCK_CHARS,
): string[] {
    if (html.length <= max) return [html];

    const pieces: string[] = [];
    let rest = html;
    let guard = 0;

    while (rest.length > max && guard < 100) {
        guard += 1;
        const { cut, stack } = cutAt(rest, max);
        if (cut <= 0) break;
        const close = [...stack].reverse().map((tag) => `</${tag}>`).join("");
        const reopen = stack.map((tag) => `<${tag}>`).join("");
        pieces.push(rest.slice(0, cut) + close);
        rest = reopen + rest.slice(cut).trimStart();
    }
    pieces.push(rest);

    return pieces.filter((piece) => plainTextOf(piece).length > 0);
}
