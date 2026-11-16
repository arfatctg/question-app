import { readdirSync } from "node:fs";
import os from "node:os";

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { describe, expect, it } from "vitest";

import { renderPageImages } from "@/lib/books/page-images";
import {
  normalizePrintOptions,
  printOptionsToQuery,
} from "@/lib/pdf/print-options";

async function twoPagePdf() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const label of ["First page", "Second page"]) {
    const page = pdf.addPage([420, 560]);
    page.drawText(label, { x: 48, y: 480, size: 24, font, color: rgb(0, 0, 0) });
  }
  return new Uint8Array(await pdf.save());
}

function pageImageDirs() {
  return readdirSync(os.tmpdir()).filter((name) => name.startsWith("book-pages-"));
}

describe("renderPageImages", () => {
  it("renders one image per page and leaves no temp directory behind", async () => {
    const before = new Set(pageImageDirs());

    const images = await renderPageImages(await twoPagePdf(), 1, 2, {
      scaleTo: 400,
    });

    expect(images.map((image) => image.pageNumber)).toEqual([1, 2]);
    for (const image of images) {
      const png = image.bytes[0] === 0x89 && image.bytes[1] === 0x50;
      const jpeg = image.bytes[0] === 0xff && image.bytes[1] === 0xd8;
      expect(png || jpeg).toBe(true);
      expect(image.mimeType).toBe(png ? "image/png" : "image/jpeg");
      expect(image.fileName).toBe(
        `page-${image.pageNumber}.${png ? "png" : "jpg"}`,
      );
      expect(image.bytes.byteLength).toBeGreaterThan(0);
    }

    const leftovers = pageImageDirs().filter((name) => !before.has(name));
    expect(leftovers).toEqual([]);
  }, 60_000);
});

describe("frozen share options", () => {
  it("survive a JSON round trip exactly as previewed", () => {
    const previewed = normalizePrintOptions({
      answers: "separate",
      labels: "bn",
      numerals: "bn",
      watermark: false,
      columns: 2,
      answerSheet: true,
      orientation: "landscape",
      pages: 2,
    });

    // What the paper row's JSONB column hands back to the shared page.
    const stored = normalizePrintOptions(JSON.parse(JSON.stringify(previewed)));

    expect(stored).toEqual(previewed);
    expect(printOptionsToQuery(stored)).toBe(printOptionsToQuery(previewed));
  });
});
