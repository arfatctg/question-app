export type PageChunk = {
  index: number;
  pageStart: number;
  pageEnd: number;
};

export type PlanChunksOptions = {
  chunkPages?: number;
  chunkBytes?: number;
  /** Estimated byte size of a page range; only used to split oversized chunks. */
  measure?: (pageStart: number, pageEnd: number) => number;
};

export const DEFAULT_CHUNK_PAGES = 8;
export const DEFAULT_CHUNK_BYTES = 24 * 1024 * 1024;
export const MAX_BOOK_PAGES = 400;

function split(
  start: number,
  end: number,
  options: PlanChunksOptions,
): PageChunk[] {
  const { chunkBytes = DEFAULT_CHUNK_BYTES, measure } = options;
  if (measure && start < end && measure(start, end) > chunkBytes) {
    const middle = Math.floor((start + end) / 2);
    return [
      ...split(start, middle, options),
      ...split(middle + 1, end, options),
    ];
  }
  return [{ index: 0, pageStart: start, pageEnd: end }];
}

/**
 * Splits a book into provider calls of a few pages each. Consecutive chunks
 * overlap by one page so text crossing a boundary is not lost; the prompt tells
 * the model to skip an exact continuation.
 */
export function planChunks(
  pageCount: number,
  contentStartPage: number | null | undefined,
  options: PlanChunksOptions = {},
): PageChunk[] {
  const chunkPages = Math.max(1, options.chunkPages ?? DEFAULT_CHUNK_PAGES);
  const first = Math.max(1, contentStartPage ?? 1);
  const last = Math.min(pageCount, MAX_BOOK_PAGES);
  if (last < first) return [];

  const ranges: PageChunk[] = [];
  let cursor = first;

  while (cursor <= last) {
    const pageEnd = Math.min(cursor + chunkPages - 1, last);
    ranges.push(...split(cursor, pageEnd, options));
    if (pageEnd >= last) break;
    cursor = pageEnd;
  }

  return ranges.map((chunk, index) => ({ ...chunk, index }));
}
