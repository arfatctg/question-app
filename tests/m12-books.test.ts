import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { readReportSnapshot, sanitizeBookHtml, type ReportSnapshot } from "@/lib/books";
import { planChunks, MAX_BOOK_PAGES } from "@/lib/books/chunking";
import { publishedBookWhere } from "@/lib/books/visibility";
import { coerceChunk, coerceOutline } from "@/lib/ai/book-extract";
import { coercePageText } from "@/lib/ai/book-page";
import { sanitizeRichHtml } from "@/lib/questions";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const orderBase = 10_000 + Math.floor(Math.random() * 80_000);

const state: {
  schoolAId: string;
  schoolBId: string;
  classSubjectId: string;
  chapterId: string;
  publishedBookId: string;
  draftBookId: string;
  archivedBookId: string;
  inactiveBookId: string;
  chapterId_inBook: string;
  contentId: string;
  reportAId: string;
  reportBId: string;
} = {} as never;

beforeAll(async () => {
  const taxonomy = await db.classSubject.findFirstOrThrow({
    select: { id: true },
  });
  state.classSubjectId = taxonomy.id;

  const [schoolA, schoolB] = await Promise.all([
    db.institution.create({
      data: {
        name: `M12 Books A ${suffix}`,
        slug: `m12-books-a-${suffix}`,
        code: `M12-A-${suffix}`,
        type: "SCHOOL",
      },
      select: { id: true },
    }),
    db.institution.create({
      data: {
        name: `M12 Books B ${suffix}`,
        slug: `m12-books-b-${suffix}`,
        code: `M12-B-${suffix}`,
        type: "SCHOOL",
      },
      select: { id: true },
    }),
  ]);
  state.schoolAId = schoolA.id;
  state.schoolBId = schoolB.id;

  const chapter = await db.chapter.create({
    data: {
      classSubjectId: state.classSubjectId,
      title: `M12 Canonical Chapter ${suffix}`,
      order: orderBase,
    },
    select: { id: true },
  });
  state.chapterId = chapter.id;

  const [published, draft, archived, inactive] = await Promise.all([
    db.book.create({
      data: {
        classSubjectId: state.classSubjectId,
        title: `M12 Published ${suffix}`,
        version: "Bangla version",
        status: "PUBLISHED",
        order: orderBase,
        publishedAt: new Date(),
      },
      select: { id: true },
    }),
    db.book.create({
      data: {
        classSubjectId: state.classSubjectId,
        title: `M12 Draft ${suffix}`,
        version: "English version",
        status: "DRAFT",
        order: orderBase + 1,
      },
      select: { id: true },
    }),
    db.book.create({
      data: {
        classSubjectId: state.classSubjectId,
        title: `M12 Archived ${suffix}`,
        version: "Archived version",
        status: "ARCHIVED",
        order: orderBase + 2,
      },
      select: { id: true },
    }),
    db.book.create({
      data: {
        classSubjectId: state.classSubjectId,
        title: `M12 Inactive ${suffix}`,
        version: "Inactive version",
        status: "PUBLISHED",
        isActive: false,
        order: orderBase + 3,
      },
      select: { id: true },
    }),
  ]);
  state.publishedBookId = published.id;
  state.draftBookId = draft.id;
  state.archivedBookId = archived.id;
  state.inactiveBookId = inactive.id;

  const bookChapter = await db.bookChapter.create({
    data: {
      bookId: published.id,
      chapterId: state.chapterId,
      title: `M12 Chapter One ${suffix}`,
      order: 1,
      pageStart: 12,
      pageEnd: 20,
    },
    select: { id: true },
  });
  state.chapterId_inBook = bookChapter.id;

  const content = await db.bookContent.create({
    data: {
      bookChapterId: bookChapter.id,
      order: 1,
      kind: "NORMAL",
      html: "<p>পাঠ্যবইয়ের একটি বাক্য</p>",
      plainText: "পাঠ্যবইয়ের একটি বাক্য",
      pageNumber: 12,
    },
    select: { id: true },
  });
  state.contentId = content.id;

  const snapshot: ReportSnapshot = {
    className: "Class Six",
    subjectName: "Bangla",
    bookTitle: `M12 Published ${suffix}`,
    version: "Bangla version",
    chapterTitle: `M12 Chapter One ${suffix}`,
    pageNumber: 12,
    excerpt: "পাঠ্যবইয়ের একটি বাক্য",
  };

  const [reportA, reportB] = await Promise.all([
    db.bookContentReport.create({
      data: {
        institutionId: schoolA.id,
        contentId: content.id,
        reason: "MISSPELLING",
        snapshot,
      },
      select: { id: true },
    }),
    db.bookContentReport.create({
      data: {
        institutionId: schoolB.id,
        contentId: content.id,
        reason: "WRONG_CONTENT",
        snapshot,
      },
      select: { id: true },
    }),
  ]);
  state.reportAId = reportA.id;
  state.reportBId = reportB.id;
});

afterAll(async () => {
  const institutionIds = [state.schoolAId, state.schoolBId].filter(Boolean);
  const bookIds = [
    state.publishedBookId,
    state.draftBookId,
    state.archivedBookId,
    state.inactiveBookId,
  ].filter(Boolean);

  if (institutionIds.length) {
    await db.bookContentReport.deleteMany({
      where: { institutionId: { in: institutionIds } },
    });
  }
  if (bookIds.length) {
    await db.book.deleteMany({ where: { id: { in: bookIds } } });
  }
  if (state.chapterId) {
    await db.chapter.deleteMany({ where: { id: state.chapterId } });
  }
  if (institutionIds.length) {
    await db.institution.deleteMany({ where: { id: { in: institutionIds } } });
  }

  await db.$disconnect();
});

describe("planChunks", () => {
  it("covers a short book and overlaps the boundary page", () => {
    const chunks = planChunks(10, 1, { chunkPages: 8 });

    expect(chunks).toEqual([
      { index: 0, pageStart: 1, pageEnd: 8 },
      { index: 1, pageStart: 8, pageEnd: 10 },
    ]);
  });

  it("starts at the content page, not page one", () => {
    const chunks = planChunks(20, 5, { chunkPages: 8 });

    expect(chunks[0]).toMatchObject({ pageStart: 5, pageEnd: 12 });
    expect(chunks.at(-1)).toMatchObject({ pageEnd: 20 });
  });

  it("keeps every chunk adjacent with one shared page", () => {
    const chunks = planChunks(21, 1, { chunkPages: 4 });

    for (let i = 1; i < chunks.length; i += 1) {
      expect(chunks[i].pageStart).toBe(chunks[i - 1].pageEnd);
      expect(chunks[i].index).toBe(i);
    }
  });

  it("halves a chunk that exceeds the byte budget", () => {
    const chunks = planChunks(10, 1, {
      chunkPages: 8,
      chunkBytes: 50,
      measure: (start, end) => (end - start + 1) * 10,
    });

    expect(chunks).toEqual([
      { index: 0, pageStart: 1, pageEnd: 4 },
      { index: 1, pageStart: 5, pageEnd: 8 },
      { index: 2, pageStart: 8, pageEnd: 10 },
    ]);
  });

  it("never plans past the page cap", () => {
    const chunks = planChunks(MAX_BOOK_PAGES + 100, 1, { chunkPages: 8 });

    expect(chunks.at(-1)?.pageEnd).toBe(MAX_BOOK_PAGES);
    expect(chunks.every((chunk) => chunk.pageEnd <= MAX_BOOK_PAGES)).toBe(true);
  });

  it("returns nothing when the content starts after the last page", () => {
    expect(planChunks(10, 11)).toEqual([]);
  });
});

describe("sanitizers", () => {
  it("keeps the book allow-list, including tables", () => {
    expect(
      sanitizeBookHtml(
        "<table><tr><th>Heading</th></tr><tr><td><strong>1</strong></td></tr></table>",
      ),
    ).toBe(
      "<table><tr><th>Heading</th></tr><tr><td><strong>1</strong></td></tr></table>",
    );
  });

  it("strips attributes, scripts and disallowed tags", () => {
    const output = sanitizeBookHtml(
      '<p onclick="steal()">Hi <img src=x onerror="steal()"></p><script>alert(1)</script>',
    );

    expect(output).toBe("<p>Hi </p>alert(1)");
    expect(output).not.toContain("onclick");
    expect(output).not.toContain("<script");
  });

  it("leaves question rich text unchanged", () => {
    expect(sanitizeRichHtml("<p><strong>a</strong><br>b</p>")).toBe(
      "<p><strong>a</strong><br>b</p>",
    );
    expect(sanitizeRichHtml("<table><tr><td>x</td></tr></table>")).toBe("x");
  });
});

describe("coercion", () => {
  it("drops unknown block kinds and empty blocks", () => {
    const chunk = coerceChunk(
      {
        pages: [
          {
            page: 3,
            blocks: [
              { chapter: 1, kind: "HEADING", html: "<p>Chapter</p>" },
              { chapter: 1, kind: "BOLD", html: "<p>Body</p>" },
              { chapter: 1, kind: "NORMAL", html: "<p>   </p>" },
              { chapter: 1, kind: "NORMAL" },
            ],
          },
        ],
      },
      { first: 1, last: 10, maxChapter: 2 },
    );

    expect(chunk.pages).toHaveLength(1);
    expect(chunk.pages[0].blocks.map((block) => block.kind)).toEqual([
      "HEADING",
      "NORMAL",
    ]);
    expect(chunk.pages[0].blocks[1].plainText).toBe("Body");
  });

  it("reads one page image into blocks with no chapter field", () => {
    const page = coercePageText({
      skip: false,
      blocks: [
        { kind: "HEADING", html: "<p>১. সতততার পুরস্কার</p>" },
        { kind: "BOLD", html: "<p><strong>bold</strong> body</p>" },
        { kind: "NORMAL", html: "<p>   </p>" },
      ],
    });

    expect(page.skip).toBe(false);
    expect(page.blocks.map((block) => block.kind)).toEqual(["HEADING", "NORMAL"]);
    expect(page.blocks[0].chapter).toBe(1);
    expect(page.blocks[0].plainText).toBe("১. সতততার পুরস্কার");
    expect(page.blocks[1].html).toBe("<p><strong>bold</strong> body</p>");
  });

  it("keeps nothing for a page the model marks as skipped", () => {
    const page = coercePageText({
      skip: true,
      skipReason: "Blank page",
      blocks: [{ kind: "NORMAL", html: "<p>leftover</p>" }],
    });

    expect(page.skip).toBe(true);
    expect(page.skipReason).toBe("Blank page");
    expect(page.blocks).toEqual([]);
  });

  it("keeps chapters moving forward from the batch floor", () => {
    const chunk = coerceChunk(
      {
        pages: [
          {
            page: 9,
            blocks: [{ chapter: 9, kind: "NORMAL", html: "<p>unknown</p>" }],
          },
          {
            page: 5,
            blocks: [{ chapter: 2, kind: "NORMAL", html: "<p>earlier</p>" }],
          },
          {
            page: 7,
            blocks: [{ chapter: 3, kind: "NORMAL", html: "<p>next</p>" }],
          },
          {
            page: 8,
            blocks: [{ chapter: 1, kind: "NORMAL", html: "<p>back</p>" }],
          },
        ],
      },
      { first: 5, last: 9, maxChapter: 3, floor: 2 },
    );

    expect(chunk.pages.map((page) => page.page)).toEqual([5, 7, 8, 9]);
    // A value beyond the chapter list is a numbering slip, so the block stays
    // in the chapter already reached instead of jumping to the last one.
    expect(chunk.pages.map((page) => page.blocks[0].chapter)).toEqual([
      2, 3, 3, 3,
    ]);
  });

  it("normalizes an outline and numbers chapters", () => {
    const outline = coerceOutline(
      {
        language: "en",
        chapters: [
          { label: "অধ্যায় ১", title: "প্রথম অধ্যায়", tocPage: "3" },
          { confidence: "low" },
        ],
        contentStartPage: 9,
      },
      30,
    );

    expect(outline.language).toBe("EN");
    expect(outline.chapters).toHaveLength(1);
    expect(outline.chapters[0]).toMatchObject({
      order: 1,
      title: "প্রথম অধ্যায়",
      tocPage: 3,
      confidence: "high",
    });
    expect(outline.contentStartPage).toBe(9);
  });
});

describe("published gate", () => {
  it("hides drafts, archived and inactive books", async () => {
    const visible = await db.book.findMany({
      where: { classSubjectId: state.classSubjectId, ...publishedBookWhere() },
      select: { id: true },
    });

    const ids = visible.map((book) => book.id);
    expect(ids).toContain(state.publishedBookId);
    expect(ids).not.toContain(state.draftBookId);
    expect(ids).not.toContain(state.archivedBookId);
    expect(ids).not.toContain(state.inactiveBookId);
  });
});

describe("book structure", () => {
  it("links a book chapter to a canonical chapter only when asked", async () => {
    const linked = await db.bookChapter.findUniqueOrThrow({
      where: { id: state.chapterId_inBook },
      select: { chapterId: true },
    });
    expect(linked.chapterId).toBe(state.chapterId);

    const unlinked = await db.bookChapter.create({
      data: {
        bookId: state.publishedBookId,
        title: `M12 Unlinked ${suffix}`,
        order: 2,
      },
      select: { id: true, chapterId: true, chapter: { select: { id: true } } },
    });
    expect(unlinked.chapterId).toBeNull();
    expect(unlinked.chapter).toBeNull();

    await db.bookChapter.delete({ where: { id: unlinked.id } });
  });

  it("refuses two chapters at the same order in one book", async () => {
    await expect(
      db.bookChapter.create({
        data: {
          bookId: state.publishedBookId,
          title: `M12 Duplicate order ${suffix}`,
          order: 1,
        },
      }),
    ).rejects.toThrow();
  });
});

describe("reports", () => {
  it("keeps each institution's reports to itself", async () => {
    const [a, b] = await Promise.all([
      db.bookContentReport.findMany({
        where: { institutionId: state.schoolAId },
        select: { id: true },
      }),
      db.bookContentReport.findMany({
        where: { institutionId: state.schoolBId },
        select: { id: true },
      }),
    ]);

    expect(a.map((report) => report.id)).toEqual([state.reportAId]);
    expect(b.map((report) => report.id)).toEqual([state.reportBId]);
  });

  it("shows the super admin both institutions' reports", async () => {
    const all = await db.bookContentReport.findMany({
      where: { contentId: state.contentId },
      select: { institutionId: true },
    });

    const institutions = new Set(all.map((report) => report.institutionId));
    expect(institutions).toEqual(
      new Set([state.schoolAId, state.schoolBId]),
    );
  });

  it("reads back the frozen snapshot", async () => {
    const report = await db.bookContentReport.findUniqueOrThrow({
      where: { id: state.reportAId },
      select: { snapshot: true, reason: true },
    });

    expect(report.reason).toBe("MISSPELLING");
    expect(readReportSnapshot(report.snapshot)).toEqual({
      className: "Class Six",
      subjectName: "Bangla",
      bookTitle: `M12 Published ${suffix}`,
      version: "Bangla version",
      chapterTitle: `M12 Chapter One ${suffix}`,
      pageNumber: 12,
      excerpt: "পাঠ্যবইয়ের একটি বাক্য",
    });
    expect(readReportSnapshot(null)).toBeNull();
    expect(readReportSnapshot(["not", "an", "object"])).toBeNull();
  });
});
