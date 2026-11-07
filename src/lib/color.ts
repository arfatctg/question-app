export const INK = "#111111";
export const WHITE = "#ffffff";

export type ThemePreset = {
  name: string;
  brand: string;
};

export const THEME_PRESETS: ThemePreset[] = [
  { name: "Forest", brand: "#276500" },
  { name: "Ocean", brand: "#1d4ed8" },
  { name: "Teal", brand: "#0f766e" },
  { name: "Indigo", brand: "#4f46e5" },
  { name: "Plum", brand: "#7e22ce" },
  { name: "Maroon", brand: "#9f1239" },
  { name: "Terracotta", brand: "#b4441f" },
  { name: "Slate", brand: "#334155" },
];

const HEX = /^#[0-9a-fA-F]{6}$/;

export function normalizeHex(value: string) {
  const trimmed = value.trim();
  if (!HEX.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

function channels(hex: string) {
  const normalized = normalizeHex(hex) ?? INK;
  return [
    Number.parseInt(normalized.slice(1, 3), 16),
    Number.parseInt(normalized.slice(3, 5), 16),
    Number.parseInt(normalized.slice(5, 7), 16),
  ] as const;
}

function linear(channel: number) {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string) {
  const [r, g, b] = channels(hex);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG 2.1 contrast ratio between two colours, from 1 to 21. */
export function contrastRatio(a: string, b: string) {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Pick the text colour (white or ink) that reads best on a brand fill. */
export function brandForeground(brand: string) {
  return contrastRatio(brand, WHITE) >= contrastRatio(brand, INK)
    ? WHITE
    : INK;
}

export type ContrastGrade = "AAA" | "AA" | "AA large" | "Fail";

export function contrastGrade(ratio: number, largeText = false): ContrastGrade {
  if (ratio >= 7) return "AAA";
  if (largeText ? ratio >= 3 : ratio >= 4.5) return "AA";
  if (largeText) return "Fail";
  return ratio >= 3 ? "AA large" : "Fail";
}
