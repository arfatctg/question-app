/**
 * Class 6–9 read Bangla and English as one subject each in the bank, but the
 * curriculum (and every medhabi chapter title) puts each chapter in the 1st or
 * 2nd paper. `scripts/bangla-english-chapters.json` records the paper for every
 * chapter title the medhabi import created, keyed `subject|title`.
 */

export type PaperCode = "bangla_1st" | "bangla_2nd" | "english_1st" | "english_2nd";

export type ChapterPaperMap = Record<string, PaperCode>;

export const PAPER_CODES: PaperCode[] = [
  "bangla_1st",
  "bangla_2nd",
  "english_1st",
  "english_2nd",
];

export function normalizeChapterTitle(title: string): string {
  return title.normalize("NFC").replace(/\s+/g, " ").trim();
}

export function chapterKey(subjectCode: string, title: string): string {
  return `${subjectCode}|${normalizeChapterTitle(title)}`;
}

/** Normalizes the `subject|title` keys once, after reading the JSON file. */
export function buildChapterPaperMap(raw: Record<string, PaperCode>): ChapterPaperMap {
  const map: ChapterPaperMap = {};
  for (const [key, paper] of Object.entries(raw)) {
    const cut = key.indexOf("|");
    if (cut < 0) continue;
    map[`${key.slice(0, cut)}|${normalizeChapterTitle(key.slice(cut + 1))}`] = paper;
  }
  return map;
}

/**
 * The paper a chapter belongs to. A title the map does not know (legacy imports
 * and hand-made chapters) falls back to the 1st paper, which is where every
 * unmatched chapter in the bank belongs.
 */
export function paperForChapter(
  subjectCode: string,
  title: string,
  map: ChapterPaperMap,
): PaperCode {
  return (
    map[chapterKey(subjectCode, title)] ??
    (subjectCode === "english" ? "english_1st" : "bangla_1st")
  );
}
