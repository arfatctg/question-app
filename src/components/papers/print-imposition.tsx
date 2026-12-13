"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  PAPER_DIMENSIONS_MM,
  PRINT_MARGIN_BOX,
  effectivePrintOrientation,
  type PaperPrintOptions,
} from "@/lib/pdf/print-options";
import styles from "./print-sheet.module.css";

const MM_TO_PX = 96 / 25.4;
const SLOT_GAP_MM = 6;

type PageSlice = {
  startY: number;
  endY: number;
};

const MARGIN_NUM_MM = {
  narrow: { top: 8, right: 8, bottom: 10, left: 8 },
  normal: { top: 16, right: 14, bottom: 18, left: 14 },
  wide: { top: 22, right: 20, bottom: 24, left: 20 },
} as const;

function isAtomicBlock(el: HTMLElement): boolean {
  if (
    el.tagName === "TABLE" ||
    el.tagName === "IMG" ||
    el.classList.contains(styles.header) ||
    el.classList.contains(styles.partBanner) ||
    el.classList.contains(styles.partBannerItem) ||
    el.classList.contains(styles.boxedPassage) ||
    el.classList.contains(styles.wordBoxTable) ||
    el.classList.contains(styles.completionTable)
  ) {
    return true;
  }
  return Boolean(
    el.querySelector(
      `table, img, .${styles.boxedPassage}, .${styles.wordBoxTable}, .${styles.completionTable}`,
    ),
  );
}

function findLineBreakInBlock(
  block: HTMLElement,
  rootTop: number,
  minTop: number,
  maxBottom: number,
): { fitBottom: number; nextTop: number } | null {
  if (isAtomicBlock(block)) return null;

  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const rawRects: { top: number; bottom: number }[] = [];
  let node = walker.nextNode();
  while (node) {
    if (node.textContent && node.textContent.trim().length > 0) {
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of Array.from(range.getClientRects())) {
        if (rect.height > 0 && rect.width > 0) {
          const top = rect.top - rootTop;
          const bottom = rect.bottom - rootTop;
          if (bottom > minTop + 1) {
            rawRects.push({ top, bottom });
          }
        }
      }
    }
    node = walker.nextNode();
  }

  if (rawRects.length === 0) return null;
  rawRects.sort((a, b) => a.top - b.top);

  const lines: { top: number; bottom: number }[] = [];
  for (const r of rawRects) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(r.top - last.top) < 4) {
      last.top = Math.min(last.top, r.top);
      last.bottom = Math.max(last.bottom, r.bottom);
    } else {
      lines.push({ top: r.top, bottom: r.bottom });
    }
  }

  let lastFitting = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].bottom <= maxBottom) {
      lastFitting = i;
    } else {
      break;
    }
  }

  if (lastFitting < 0 || lastFitting + 1 >= lines.length) return null;
  return {
    fitBottom: lines[lastFitting].bottom,
    nextTop: lines[lastFitting + 1].top,
  };
}

function collectQuestionSubBlocks(questionEl: HTMLElement): HTMLElement[] {
  const body = questionEl.querySelector(`:scope > .${styles.questionHead} > .${styles.questionBody}`);
  if (!body) return [questionEl];

  const subBlocks: HTMLElement[] = [];
  for (const child of Array.from(body.children) as HTMLElement[]) {
    if (child.classList.contains(styles.parts)) {
      const parts = Array.from(child.children) as HTMLElement[];
      if (parts.length > 1) {
        subBlocks.push(...parts);
        continue;
      }
    } else if (child.classList.contains(styles.sentenceOrder)) {
      const items = Array.from(child.children) as HTMLElement[];
      if (items.length > 1) {
        subBlocks.push(...items);
        continue;
      }
    }
    subBlocks.push(child);
  }

  return subBlocks.length > 1 ? subBlocks : [questionEl];
}

function collectBreakableBlocks(root: HTMLElement): HTMLElement[] {
  const blocks: HTMLElement[] = [];
  const children = Array.from(root.children) as HTMLElement[];

  for (const child of children) {
    if (child.classList.contains(styles.groups)) {
      for (const groupChild of Array.from(child.children) as HTMLElement[]) {
        if (groupChild.classList.contains(styles.groupBlock)) {
          const list = groupChild.querySelector(
            `:scope > .${styles.questions}, :scope > .${styles.subQuestions}`,
          );
          if (list) {
            const listItems = Array.from(list.children) as HTMLElement[];
            if (listItems.length > 0) {
              for (const item of listItems) {
                blocks.push(...collectQuestionSubBlocks(item));
              }
              continue;
            }
          }
          blocks.push(groupChild);
        } else if (groupChild.classList.contains(styles.passageBlock)) {
          const passageChildren = Array.from(groupChild.children) as HTMLElement[];
          if (passageChildren.length > 0) {
            blocks.push(...passageChildren);
          } else {
            blocks.push(groupChild);
          }
        } else {
          blocks.push(groupChild);
        }
      }
    } else if (child.classList.contains(styles.questions)) {
      for (const item of Array.from(child.children) as HTMLElement[]) {
        blocks.push(...collectQuestionSubBlocks(item));
      }
    } else if (child.classList.contains(styles.answerKey)) {
      const list = child.querySelector(`:scope > .${styles.answerList}`);
      if (list) {
        blocks.push(...(Array.from(list.children) as HTMLElement[]));
      } else {
        blocks.push(child);
      }
    } else {
      blocks.push(child);
    }
  }

  return blocks;
}

function SlicedPage({
  source,
  slice,
  pageWpx,
  pageHpx,
  scale,
}: {
  source: HTMLElement | null;
  slice: PageSlice | null;
  pageWpx: number;
  pageHpx: number;
  scale: number;
}) {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    mount.innerHTML = "";
    if (!source || !slice) return;

    const clone = source.cloneNode(true) as HTMLElement;
    clone.style.margin = "0";
    clone.style.width = `${pageWpx}px`;
    clone.style.transform = `translateY(-${slice.startY}px)`;
    mount.appendChild(clone);
  }, [source, slice, pageWpx]);

  const sliceHeight = slice ? Math.max(0, slice.endY - slice.startY) : 0;

  return (
    <div
      className={styles.impositionSlot}
      style={{
        width: `${pageWpx * scale}px`,
        height: `${pageHpx * scale}px`,
      }}
    >
      {slice ? (
        <div
          style={{
            width: `${pageWpx}px`,
            height: `${pageHpx}px`,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
            overflow: "hidden",
          }}
        >
          <div
            ref={mountRef}
            style={{
              width: `${pageWpx}px`,
              height: `${Math.min(pageHpx, sliceHeight)}px`,
              overflow: "hidden",
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

export function PrintImposition({
  options,
  brandColor,
  watermarkLabel,
  children,
}: {
  options: PaperPrintOptions;
  brandColor: string;
  watermarkLabel: string;
  children: ReactNode;
}) {
  const measureRef = useRef<HTMLDivElement>(null);
  const [slices, setSlices] = useState<PageSlice[]>([]);
  const [sourceNode, setSourceNode] = useState<HTMLElement | null>(null);

  const dims = useMemo(() => {
    const base = PAPER_DIMENSIONS_MM[options.paperSize];
    const m = MARGIN_NUM_MM[options.margin];
    const orient = effectivePrintOrientation(options);

    const sheetWmm = orient === "landscape" ? base.height : base.width;
    const sheetHmm = orient === "landscape" ? base.width : base.height;
    const availWmm = sheetWmm - m.left - m.right;
    const availHmm = sheetHmm - m.top - m.bottom;

    const cols = 2;
    const rows =
      options.printType === "general" && options.pagesPerSheet === 4 ? 2 : 1;
    const gapMm =
      options.printType === "booklet" || options.printType === "divided"
        ? m.left + m.right
        : SLOT_GAP_MM;

    const slotWmm = (availWmm - gapMm * (cols - 1)) / cols;
    const slotHmm = (availHmm - SLOT_GAP_MM * (rows - 1)) / rows;

    // Logical portrait page content box so 2-column MCQ and header proportions stay intact.
    const pageWmm = base.width - m.left - m.right;
    const pageHmm = base.height - m.top - m.bottom;

    const scale = Math.min(slotWmm / pageWmm, slotHmm / pageHmm);

    return {
      sheetWmm,
      sheetHmm,
      availWmm,
      availHmm,
      cols,
      rows,
      gapMm,
      pageWmm,
      pageHmm,
      pageWpx: pageWmm * MM_TO_PX,
      pageHpx: pageHmm * MM_TO_PX,
      scale,
      marginCss: PRINT_MARGIN_BOX[options.margin].css,
    };
  }, [options]);

  useLayoutEffect(() => {
    const root = measureRef.current;
    if (!root) return;

    const compute = () => {
      const rootRect = root.getBoundingClientRect();
      const blocks = collectBreakableBlocks(root);
      const pageMaxH = dims.pageHpx;
      const totalH = root.scrollHeight;

      const nextSlices: PageSlice[] = [];
      let pageStart = 0;
      let prevBottom = 0;

      for (const block of blocks) {
        const rect = block.getBoundingClientRect();
        const top = Math.max(0, rect.top - rootRect.top);
        const bottom = Math.max(top, rect.bottom - rootRect.top);

        while (bottom - pageStart > pageMaxH) {
          const lineBreak = findLineBreakInBlock(
            block,
            rootRect.top,
            pageStart,
            pageStart + pageMaxH,
          );
          if (lineBreak) {
            const endY = Math.min(
              pageStart + pageMaxH,
              Math.max(pageStart + 1, Math.ceil(lineBreak.fitBottom) + 1),
            );
            nextSlices.push({ startY: pageStart, endY });
            pageStart = Math.floor(lineBreak.nextTop);
            prevBottom = pageStart;
            continue;
          }

          if (top > pageStart + 8) {
            const endY = Math.min(
              pageStart + pageMaxH,
              Math.max(pageStart + 1, Math.ceil(prevBottom) + 1),
            );
            nextSlices.push({ startY: pageStart, endY });
            pageStart = Math.floor(top);
          } else {
            break;
          }
        }
        prevBottom = Math.max(prevBottom, bottom);
      }

      if (totalH > pageStart || nextSlices.length === 0) {
        nextSlices.push({
          startY: pageStart,
          endY: Math.max(pageStart + 1, Math.ceil(totalH) + 1),
        });
      }

      setSlices(nextSlices);
      setSourceNode(root);
    };

    compute();
    document.fonts?.ready.then(compute).catch(() => undefined);
  }, [dims.pageHpx, dims.pageWpx, options]);

  const sheetGroups = useMemo(() => {
    const count = slices.length;
    if (count === 0) return [];

    if (options.printType === "divided") {
      return slices.map((slice, index) => ({
        key: `divided-${index}`,
        slots: [slice, slice],
      }));
    }

    if (options.printType === "booklet") {
      const totalSlots = Math.max(4, Math.ceil(count / 4) * 4);
      const groups: { key: string; slots: (PageSlice | null)[] }[] = [];
      for (let i = 0; i < totalSlots / 4; i += 1) {
        const leftOuter = totalSlots - 1 - 2 * i;
        const rightOuter = 2 * i;
        const leftInner = 2 * i + 1;
        const rightInner = totalSlots - 2 - 2 * i;
        const outerSlots = [slices[leftOuter] ?? null, slices[rightOuter] ?? null];
        if (outerSlots.some(Boolean)) {
          groups.push({
            key: `booklet-${i}-outer`,
            slots: outerSlots,
          });
        }
        const innerSlots = [slices[leftInner] ?? null, slices[rightInner] ?? null];
        if (innerSlots.some(Boolean)) {
          groups.push({
            key: `booklet-${i}-inner`,
            slots: innerSlots,
          });
        }
      }
      return groups;
    }

    // General with 2 or 4 pages per sheet
    const perSheet = dims.cols * dims.rows;
    const groups: { key: string; slots: (PageSlice | null)[] }[] = [];
    for (let i = 0; i < count; i += perSheet) {
      const slots: (PageSlice | null)[] = [];
      for (let j = 0; j < perSheet; j += 1) {
        slots.push(slices[i + j] ?? null);
      }
      groups.push({ key: `nup-${i}`, slots });
    }
    return groups;
  }, [slices, options.printType, dims.cols, dims.rows]);

  const sheetVars = {
    "--print-brand": brandColor,
    "--question-font-size": `${options.fontSize}pt`,
    "--sheet-w": `${dims.sheetWmm}mm`,
    "--sheet-h": `${dims.sheetHmm}mm`,
    "--sheet-pad": dims.marginCss,
    "--sheet-avail-h": `${dims.availHmm}mm`,
  } as CSSProperties;

  return (
    <div className={styles.canvas}>
      {/* Hidden measurement host at exact logical portrait page width */}
      <div
        aria-hidden
        className={styles.measureHost}
        style={{
          ...sheetVars,
          width: `${dims.pageWmm}mm`,
        }}
      >
        <div
          ref={measureRef}
          className={[
            styles.content,
            options.columns > 1 ? styles[`col${options.columns}`] : "",
            options.boldQuestionTitles ? styles.boldQuestionTitles : "",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {children}
        </div>
      </div>

      {sheetGroups.map((sheet) => (
        <article
          key={sheet.key}
          className={styles.impositionSheet}
          style={sheetVars}
        >
          {options.watermark ? (
            <div className={styles.watermark} aria-hidden>
              <span>{watermarkLabel}</span>
            </div>
          ) : null}

          {options.printType === "divided" && options.cuttingGuide ? (
            <div className={styles.cuttingGuide} aria-hidden />
          ) : null}

          <div
            className={styles.impositionGrid}
            style={{
              gridTemplateColumns: `repeat(${dims.cols}, max-content)`,
              columnGap: `${dims.gapMm}mm`,
              rowGap: `${SLOT_GAP_MM}mm`,
            }}
          >
            {sheet.slots.map((slice, slotIndex) => (
              <SlicedPage
                key={slotIndex}
                source={sourceNode}
                slice={slice}
                pageWpx={dims.pageWpx}
                pageHpx={dims.pageHpx}
                scale={dims.scale}
              />
            ))}
          </div>
        </article>
      ))}
    </div>
  );
}
