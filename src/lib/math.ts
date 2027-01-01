/**
 * Lightweight, zero-dependency inline math renderer for `$...$` and `\(...\)`
 * expressions (fractions, powers, roots, pi, geometry symbols, operators).
 * Produces pure HTML+CSS that works in React, contentEditable previews,
 * browser print, and headless Puppeteer PDF export without external fonts.
 */

const SYMBOL_MAP: Record<string, string> = {
  "\\pi": "π",
  "\\times": "×",
  "\\div": "÷",
  "\\pm": "±",
  "\\mp": "∓",
  "\\cdot": "·",
  "\\leq": "≤",
  "\\le": "≤",
  "\\geq": "≥",
  "\\ge": "≥",
  "\\neq": "≠",
  "\\ne": "≠",
  "\\approx": "≈",
  "\\equiv": "≡",
  "\\infty": "∞",
  "\\triangle": "△",
  "\\angle": "∠",
  "\\circ": "°",
  "\\degree": "°",
  "\\perp": "⊥",
  "\\parallel": "∥",
  "\\therefore": "∴",
  "\\because": "∵",
  "\\theta": "θ",
  "\\alpha": "α",
  "\\beta": "β",
  "\\gamma": "γ",
  "\\delta": "δ",
  "\\lambda": "λ",
  "\\rho": "ρ",
  "\\mu": "μ",
  "\\omega": "ω",
  "\\eta": "η",
  "\\phi": "φ",
  "\\epsilon": "ε",
  "\\sigma": "σ",
  "\\tau": "τ",
  "\\Delta": "Δ",
  "\\Sigma": "Σ",
  "\\Omega": "Ω",
  "\\Rightarrow": "⇒",
  "\\implies": "⇒",
  "\\iff": "⇔",
  "\\rightarrow": "→",
  "\\to": "→",
  "\\leftarrow": "←",
  "\\notin": "∉",
  "\\in": "∈",
  "\\subset": "⊂",
  "\\subseteq": "⊆",
  "\\cup": "∪",
  "\\cap": "∩",
  "\\emptyset": "∅",
  "\\varnothing": "∅",
  "\\setminus": "∖",
  "\\longrightarrow": "⟶",
  "\\rightleftharpoons": "⇌",
  "\\propto": "∝",
  "\\square": "□",
  "\\AA": "Å",
  "\\int": "∫",
  "\\sum": "∑",
  "\\cdots": "⋯",
  "\\ldots": "…",
  "\\dots": "…",
  "\\sin": "sin",
  "\\cos": "cos",
  "\\tan": "tan",
  "\\cot": "cot",
  "\\sec": "sec",
  "\\csc": "csc",
  "\\cosec": "cosec",
  "\\log": "log",
  "\\ln": "ln",
  "\\lim": "lim",
  "\\max": "max",
  "\\min": "min",
  "\\deg": "deg",
  "\\%": "%",
};

function readBraced(src: string, start: number): { content: string; end: number } | null {
  if (src[start] !== "{") return null;
  let depth = 0;
  for (let i = start; i < src.length; i += 1) {
    if (src[i] === "{") depth += 1;
    else if (src[i] === "}") {
      depth -= 1;
      if (depth === 0) {
        return { content: src.slice(start + 1, i), end: i + 1 };
      }
    }
  }
  return null;
}

function readAtom(src: string, start: number): { content: string; end: number } | null {
  let i = start;
  while (i < src.length && src[i] === " ") i += 1;
  if (i >= src.length) return null;

  if (src[i] === "{") return readBraced(src, i);

  if (src[i] === "\\") {
    const cmdMatch = /^\\[a-zA-Z]+/.exec(src.slice(i));
    if (cmdMatch) {
      return { content: cmdMatch[0], end: i + cmdMatch[0].length };
    }
  }

  return { content: src[i], end: i + 1 };
}

function recoverMangledLatex(expr: string): string {
  // Recover common LaTeX commands whose single backslash was consumed as a JSON
  // control escape (\t, \f, \b) by an LLM response.
  return expr
    .replace(/\t(ext|imes|heta|riangle|an|au|o|frac)\b/g, "\\t$1")
    .replace(/\f(rac)\b/g, "\\f$1")
    .replace(/\b\u0008(eta|ar|inom|egin)\b/g, "\\b$1")
    .replace(/\u0008(eta|ar|inom|egin)\b/g, "\\b$1");
}

function renderMathBody(rawExpr: string): string {
  const expr = recoverMangledLatex(rawExpr);
  let out = "";
  let i = 0;

  while (i < expr.length) {
    if (expr.startsWith("\\frac", i) || expr.startsWith("\\dfrac", i)) {
      const cmdLen = expr.startsWith("\\dfrac", i) ? 6 : 5;
      let cursor = i + cmdLen;
      while (cursor < expr.length && expr[cursor] === " ") cursor += 1;
      const num = readAtom(expr, cursor);
      if (num) {
        let denStart = num.end;
        while (denStart < expr.length && expr[denStart] === " ") denStart += 1;
        const den = readAtom(expr, denStart);
        if (den) {
          out += `<span class="math-frac"><span class="math-frac-num">${renderMathBody(num.content)}</span><span class="math-frac-den">${renderMathBody(den.content)}</span></span>`;
          i = den.end;
          continue;
        }
      }
    }

    if (expr.startsWith("\\sqrt", i)) {
      let cursor = i + 5;
      while (cursor < expr.length && expr[cursor] === " ") cursor += 1;
      let indexHtml = "";
      if (expr[cursor] === "[") {
        const closeBracket = expr.indexOf("]", cursor + 1);
        if (closeBracket !== -1) {
          const idxExpr = expr.slice(cursor + 1, closeBracket);
          indexHtml = `<sup class="math-sqrt-idx">${renderMathBody(idxExpr)}</sup>`;
          cursor = closeBracket + 1;
          while (cursor < expr.length && expr[cursor] === " ") cursor += 1;
        }
      }
      const body = readAtom(expr, cursor);
      if (body) {
        out += `<span class="math-sqrt">${indexHtml}<span class="math-sqrt-rad" contenteditable="false">√</span><span class="math-sqrt-body">${renderMathBody(body.content)}</span></span>`;
        i = body.end;
        continue;
      }
    }

    if (expr[i] === "^" || expr[i] === "_") {
      const tag = expr[i] === "^" ? "sup" : "sub";
      const atom = readAtom(expr, i + 1);
      if (atom) {
        if (tag === "sup" && (atom.content === "\\circ" || atom.content === "\\degree")) {
          out += "°";
        } else {
          out += `<${tag}>${renderMathBody(atom.content)}</${tag}>`;
        }
        i = atom.end;
        continue;
      }
    }

    if (expr[i] === "\\") {
      const nextChar = expr[i + 1];
      if (nextChar === "%" || nextChar === "{" || nextChar === "}" || nextChar === "_") {
        out += nextChar;
        i += 2;
        continue;
      }
      if (nextChar === "," || nextChar === ";" || nextChar === ":" || nextChar === " ") {
        out += " ";
        i += 2;
        continue;
      }
      if (nextChar === "!") {
        i += 2;
        continue;
      }
      const cmdMatch = /^\\[a-zA-Z]+/.exec(expr.slice(i));
      if (cmdMatch) {
        const cmd = cmdMatch[0];
        if (cmd === "\\xrightarrow" || cmd === "\\xleftarrow") {
          let cursor = i + cmd.length;
          while (cursor < expr.length && expr[cursor] === " ") cursor += 1;
          let below = "";
          if (expr[cursor] === "[") {
            const closeBracket = expr.indexOf("]", cursor + 1);
            if (closeBracket !== -1) {
              below = expr.slice(cursor + 1, closeBracket).trim();
              cursor = closeBracket + 1;
              while (cursor < expr.length && expr[cursor] === " ") cursor += 1;
            }
          }
          let above = "";
          if (expr[cursor] === "{") {
            const braced = readBraced(expr, cursor);
            if (braced) {
              above = braced.content.trim();
              cursor = braced.end;
            }
          } else if (cursor < expr.length && !/[\s$+<>=]/.test(expr[cursor])) {
            const wordMatch = /^[^\s$+<>=]+/.exec(expr.slice(cursor));
            if (wordMatch) {
              above = wordMatch[0];
              cursor += above.length;
            }
          }
          const arrowChar = cmd === "\\xleftarrow" ? "⟵" : "⟶";
          if (above || below) {
            out += `<span class="inline-flex flex-col items-center align-middle mx-1 leading-none"><span style="font-size:0.72em;line-height:1.1">${above ? renderMathBody(above) : "&nbsp;"}</span><span style="line-height:0.9">${arrowChar}</span><span style="font-size:0.72em;line-height:1.1">${below ? renderMathBody(below) : "&nbsp;"}</span></span>`;
          } else {
            out += arrowChar;
          }
          i = cursor;
          continue;
        }
        if (
          cmd === "\\text" ||
          cmd === "\\mathrm" ||
          cmd === "\\textrm" ||
          cmd === "\\operatorname" ||
          cmd === "\\unit" ||
          cmd === "\\textbf" ||
          cmd === "\\mathbf" ||
          cmd === "\\textit" ||
          cmd === "\\underline" ||
          cmd === "\\overline" ||
          cmd === "\\bar" ||
          cmd === "\\overrightarrow" ||
          cmd === "\\hat"
        ) {
          let cursor = i + cmd.length;
          while (cursor < expr.length && expr[cursor] === " ") cursor += 1;
          const braced = readBraced(expr, cursor);
          if (braced) {
            if (cmd === "\\textbf" || cmd === "\\mathbf") out += `<strong>${renderMathBody(braced.content)}</strong>`;
            else if (cmd === "\\textit") out += `<em>${renderMathBody(braced.content)}</em>`;
            else if (cmd === "\\underline") out += `<u>${renderMathBody(braced.content)}</u>`;
            else if (cmd === "\\overline" || cmd === "\\bar" || cmd === "\\overrightarrow") {
              out += `<span style="text-decoration:overline">${renderMathBody(braced.content)}</span>`;
            } else if (cmd === "\\hat") out += `${renderMathBody(braced.content)}&#770;`;
            else out += braced.content;
            i = braced.end;
            continue;
          }
          i = cursor;
          continue;
        }
        if (cmd === "\\binom") {
          let cursor = i + cmd.length;
          while (cursor < expr.length && expr[cursor] === " ") cursor += 1;
          const top = readAtom(expr, cursor);
          if (top) {
            let botStart = top.end;
            while (botStart < expr.length && expr[botStart] === " ") botStart += 1;
            const bot = readAtom(expr, botStart);
            if (bot) {
              out += `(${renderMathBody(top.content)} choose ${renderMathBody(bot.content)})`;
              i = bot.end;
              continue;
            }
          }
        }
        if (cmd === "\\quad" || cmd === "\\qquad") {
          out += " ";
          i += cmd.length;
          continue;
        }
        if (cmd in SYMBOL_MAP) {
          out += SYMBOL_MAP[cmd];
          i += cmd.length;
          continue;
        }
        if (cmd === "\\left" || cmd === "\\right") {
          i += cmd.length;
          continue;
        }
      }
    }

    if (expr[i] === "{" || expr[i] === "}") {
      i += 1;
      continue;
    }

    out += expr[i];
    i += 1;
  }

  return out;
}

const INLINE_MATH_PATTERN =
  /\\\(([^<\n]+?)\\\)|\$(?!\s)([^<\n$]+?)(?<!\s)\$/g;

/** Returns true when `html` contains `$...$` or `\(...\)` math syntax. */
export function hasMathSyntax(html: string): boolean {
  INLINE_MATH_PATTERN.lastIndex = 0;
  return INLINE_MATH_PATTERN.test(html);
}

const BLANK_BOX_PATTERN = /\[\[box\]\]|[□☐]/g;
const BLANK_BOX_HTML =
  '<span class="math-blank-box" style="display:inline-block;width:2.2em;height:1.45em;border:1.25px solid currentColor;vertical-align:middle;margin:0 0.2em;border-radius:1px;" aria-label="blank">&nbsp;</span>';

/** Returns true when `text` contains a blank-box token (`□`, `☐`, or `[[box]]`). */
export function hasBlankBoxSyntax(text: string): boolean {
  return text.includes("□") || text.includes("☐") || text.includes("[[box]]");
}

function replaceBlankBoxesOutsideTags(html: string): string {
  if (!hasBlankBoxSyntax(html)) return html;
  return html
    .split(/(<[^>]+>)/g)
    .map((part, idx) =>
      idx % 2 === 1 ? part : part.replace(BLANK_BOX_PATTERN, BLANK_BOX_HTML),
    )
    .join("");
}

/**
 * Replaces `$...$` and `\(...\)` math delimiters and inline blank boxes
 * (`□`, `☐`, `[[box]]`) in already-sanitized HTML with styled HTML elements.
 * Leaves `$100` prices untouched.
 */
export function renderMathInHtml(html: string): string {
  if (!html) return html;
  let out = html;
  if (out.includes("$") || out.includes("\\(")) {
    out = out.replace(
      INLINE_MATH_PATTERN,
      (match, parenExpr: string | undefined, dollarExpr: string | undefined) => {
        const expr = parenExpr ?? dollarExpr ?? "";
        // Avoid treating "$10 and $20" style currency as math, while still rendering "$16$".
        if (dollarExpr && /^\d+(?:[.,]\d+)?\s/.test(dollarExpr) && !/[\\^_{}]/.test(dollarExpr)) {
          return match;
        }
        return `<span class="math-expr">${renderMathBody(expr)}</span>`;
      },
    );
  }
  if (out.includes("\\xrightarrow") || out.includes("\\xleftarrow")) {
    out = out
      .split(/(<[^>]+>)/g)
      .map((part, idx) =>
        idx % 2 === 1 || (!part.includes("\\xrightarrow") && !part.includes("\\xleftarrow"))
          ? part
          : part.replace(
              /\\x(?:right|left)arrow(?:\[[^\]]*\])?(?:\{[^}]*\}|[^\s$+<>=]*)/g,
              (m) => `<span class="math-expr">${renderMathBody(m)}</span>`,
            ),
      )
      .join("");
  }
  return replaceBlankBoxesOutsideTags(out);
}

function findMatchingSpanEnd(html: string, openTagEnd: number): number {
  let depth = 1;
  let i = openTagEnd;
  while (i < html.length) {
    const nextOpen = html.indexOf("<span", i);
    const nextClose = html.indexOf("</span>", i);
    if (nextClose === -1) return html.length;
    if (nextOpen !== -1 && nextOpen < nextClose) {
      depth += 1;
      const tagEnd = html.indexOf(">", nextOpen);
      i = tagEnd === -1 ? nextOpen + 5 : tagEnd + 1;
    } else {
      depth -= 1;
      if (depth === 0) return nextClose;
      i = nextClose + 7;
    }
  }
  return html.length;
}

function extractSpanByClass(html: string, className: string): string | null {
  const pattern = new RegExp(
    `<span\\b[^>]*class="[^"]*\\b${className}\\b[^"]*"[^>]*>`,
    "i",
  );
  const match = pattern.exec(html);
  if (!match) return null;
  const start = match.index + match[0].length;
  const end = findMatchingSpanEnd(html, start);
  return html.slice(start, end);
}

function innerMathToLatex(html: string): string {
  const converted = mathHtmlToSource(html, true);
  return converted
    .replace(/<sup>([\s\S]*?)<\/sup>/gi, (_, body: string) => `^{${body}}`)
    .replace(/<sub>([\s\S]*?)<\/sub>/gi, (_, body: string) => `_{${body}}`)
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/\u200B/g, "")
    .trim();
}

/**
 * Converts visual `.math-frac` / `.math-sqrt` / `.math-expr` spans edited in
 * RichTextEditor back into portable `$...$` LaTeX syntax for storage.
 */
export function mathHtmlToSource(html: string, insideMath = false): string {
  if (!html) return html;
  const out = html.replace(/\u200B/g, "");

  const spanPattern =
    /<span\b[^>]*class="[^"]*\b(math-expr|math-frac|math-sqrt)\b[^"]*"[^>]*>/i;

  let result = "";
  let cursor = 0;

  while (cursor < out.length) {
    const slice = out.slice(cursor);
    const match = spanPattern.exec(slice);
    if (!match) {
      result += slice;
      break;
    }

    const matchStart = cursor + match.index;
    result += out.slice(cursor, matchStart);

    const openEnd = matchStart + match[0].length;
    const closeStart = findMatchingSpanEnd(out, openEnd);
    const inner = out.slice(openEnd, closeStart);
    const kind = match[1].toLowerCase();

    if (kind === "math-frac") {
      const numRaw = extractSpanByClass(inner, "math-frac-num") ?? "";
      const denRaw = extractSpanByClass(inner, "math-frac-den") ?? "";
      const latex = `\\frac{${innerMathToLatex(numRaw)}}{${innerMathToLatex(denRaw)}}`;
      result += insideMath ? latex : `$${latex}$`;
    } else if (kind === "math-sqrt") {
      const idxMatch = /<sup\b[^>]*class="[^"]*\bmath-sqrt-idx\b[^"]*"[^>]*>([\s\S]*?)<\/sup>/i.exec(inner);
      const bodyRaw = extractSpanByClass(inner, "math-sqrt-body") ?? "";
      const idxLatex = idxMatch ? innerMathToLatex(idxMatch[1]) : "";
      const latex = idxLatex
        ? `\\sqrt[${idxLatex}]{${innerMathToLatex(bodyRaw)}}`
        : `\\sqrt{${innerMathToLatex(bodyRaw)}}`;
      result += insideMath ? latex : `$${latex}$`;
    } else {
      const body = innerMathToLatex(inner);
      result += insideMath ? body : body ? `$${body}$` : "";
    }

    cursor = closeStart + (out.startsWith("</span>", closeStart) ? 7 : 0);
  }

  return result;
}

export const MATH_TOOLBAR_ITEMS = [
  { label: "Fraction", short: "a/b", snippet: "$\\frac{a}{b}$" },
  { label: "Power", short: "x²", snippet: "$x^{2}$" },
  { label: "Subscript", short: "x₂", snippet: "$x_{1}$" },
  { label: "Root", short: "√x", snippet: "$\\sqrt{x}$" },
  { label: "nth root", short: "ⁿ√x", snippet: "$\\sqrt[3]{x}$" },
  { label: "Pi", short: "π", snippet: "$\\pi$" },
  { label: "Degree", short: "°", snippet: "$90^\\circ$" },
  { label: "Triangle", short: "△", snippet: "$\\triangle ABC$" },
  { label: "Angle", short: "∠", snippet: "$\\angle ABC$" },
  { label: "Multiply", short: "×", snippet: "×" },
  { label: "Divide", short: "÷", snippet: "÷" },
  { label: "Plus/minus", short: "±", snippet: "±" },
  { label: "Less or equal", short: "≤", snippet: "≤" },
  { label: "Greater or equal", short: "≥", snippet: "≥" },
  { label: "Not equal", short: "≠", snippet: "≠" },
  { label: "Blank box", short: "□", snippet: " □ " },
] as const;
