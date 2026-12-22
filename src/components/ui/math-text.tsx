import { hasBlankBoxSyntax, renderMathInHtml } from "@/lib/math";
import { escapeText } from "@/lib/questions";

/**
 * Renders plain-text question excerpts with inline `$...$` / `\(...\)` math
 * formatted as fractions, roots, powers, symbols, and inline blank boxes (`□`).
 */
export function MathText({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  if (!text) return null;
  if (!text.includes("$") && !text.includes("\\(") && !hasBlankBoxSyntax(text)) {
    return <span className={className}>{text}</span>;
  }
  const html = renderMathInHtml(escapeText(text));
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
