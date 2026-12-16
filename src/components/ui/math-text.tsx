import { renderMathInHtml } from "@/lib/math";
import { escapeText } from "@/lib/questions";

/**
 * Renders plain-text question excerpts with inline `$...$` / `\(...\)` math
 * formatted as fractions, roots, powers, and symbols.
 */
export function MathText({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  if (!text) return null;
  if (!text.includes("$") && !text.includes("\\(")) {
    return <span className={className}>{text}</span>;
  }
  const html = renderMathInHtml(escapeText(text));
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
