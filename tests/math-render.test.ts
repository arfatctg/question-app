import { describe, expect, it } from "vitest";
import {
  hasMathSyntax,
  mathHtmlToSource,
  renderMathInHtml,
} from "@/lib/math";
import { questionExcerpt } from "@/lib/questions";

describe("math rendering", () => {
  it("detects inline math syntax", () => {
    expect(hasMathSyntax("Solve $\\frac{3}{8}$ of $x^2$")).toBe(true);
    expect(hasMathSyntax("Angle \\(\\angle ABC = 90^\\circ\\)")).toBe(true);
    expect(hasMathSyntax("Plain question text")).toBe(false);
  });

  it("renders fractions, powers, roots, pi, and geometry symbols", () => {
    const out = renderMathInHtml(
      "<p>Find $\\frac{x-y}{xy} + p^2 - \\sqrt{5}p + \\sqrt[3]{8} + \\pi$ and $\\triangle ABC$, $\\angle ABC = 90^\\circ$</p>",
    );
    expect(out).toContain('class="math-frac"');
    expect(out).toContain('class="math-frac-num">x-y</span>');
    expect(out).toContain('class="math-frac-den">xy</span>');
    expect(out).toContain("p<sup>2</sup>");
    expect(out).toContain(
      'class="math-sqrt-rad" contenteditable="false">√</span><span class="math-sqrt-body">5</span>',
    );
    expect(out).toContain('<sup class="math-sqrt-idx">3</sup>');
    expect(out).toContain("π");
    expect(out).toContain("△ ABC");
    expect(out).toContain("∠ ABC = 90°");
  });

  it("handles nested fractions and avoids currency", () => {
    const nested = renderMathInHtml("$\\frac{a^2 + \\frac{1}{a^2}}{2}$");
    expect(nested).toContain("a<sup>2</sup>");
    expect(nested.match(/math-frac-num/g)?.length).toBe(2);

    const price = renderMathInHtml("Book costs $10 and pen costs $20");
    expect(price).not.toContain("math-expr");
  });

  it("round-trips visual math HTML back to LaTeX source", () => {
    const src =
      "<p>Simplify $\\frac{1}{A}$ and $\\sqrt{5}$ and $\\sqrt[3]{8}$</p>";
    const visual = renderMathInHtml(src);
    expect(visual).toContain("math-frac");
    expect(visual).toContain("math-sqrt");
    const back = mathHtmlToSource(visual);
    expect(back).toBe(
      "<p>Simplify $\\frac{1}{A}$ and $\\sqrt{5}$ and $\\sqrt[3]{8}$</p>",
    );
  });

  it("renders trig functions and avoids cutting mid-math in excerpts", () => {
    const trig = renderMathInHtml(
      "$\\tan A = \\frac{1}{\\sqrt{3}}$ এবং $\\csc^2 A - \\sec^2 A$",
    );
    expect(trig).toContain("tan A =");
    expect(trig).toContain("csc<sup>2</sup> A - sec<sup>2</sup> A");

    const excerpt = questionExcerpt(
      "$\\tan A = \\frac{1}{\\sqrt{3}}$ হলে, $\\csc^2 A - \\sec^2 A$ এর মান নির্ণয় করো।",
      45,
    );
    expect((excerpt.match(/\$/g) ?? []).length % 2).toBe(0);
  });
});
