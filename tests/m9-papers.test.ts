import { rm } from "node:fs/promises";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  emptyPaperListFilters,
  hasPaperListFilters,
  paperListWhere,
  parsePaperListFilters,
} from "@/lib/paper-list-filters";
import {
  defaultPrintOptions,
  formatPrintDuration,
  formatPrintNumber,
  normalizePrintOptions,
  parsePrintOptions,
  printOptionsToQuery,
  toBengaliDigits,
} from "@/lib/pdf/print-options";
import {
  createSignedToken,
  verifySignedToken,
  type DownloadTokenPayload,
  type PrintTokenPayload,
} from "@/lib/pdf/tokens";
import {
  exportStorageKey,
  readExportFile,
  writeExportFile,
} from "@/lib/pdf/storage";

describe("paper list filters", () => {
  it("returns empty filters for missing input", () => {
    expect(parsePaperListFilters({})).toEqual(emptyPaperListFilters);
  });

  it("accepts known statuses and ignores unknown ones", () => {
    expect(parsePaperListFilters({ status: "FINALIZED" }).status).toBe(
      "FINALIZED",
    );
    expect(parsePaperListFilters({ status: "ARCHIVED" }).status).toBe("all");
  });

  it("normalises the all sentinel and trims ids", () => {
    const filters = parsePaperListFilters({
      classId: "all",
      examId: `  ${"e".repeat(60)}  `,
    });
    expect(filters.classId).toBe("");
    expect(filters.examId).toHaveLength(40);
  });

  it("keeps only four-digit years", () => {
    expect(parsePaperListFilters({ year: "2026" }).year).toBe("2026");
    expect(parsePaperListFilters({ year: "26" }).year).toBe("");
    expect(parsePaperListFilters({ year: "abcd" }).year).toBe("");
  });

  it("takes the first value of a repeated query parameter", () => {
    expect(
      parsePaperListFilters({ status: ["DRAFT", "COMPLETE"] }).status,
    ).toBe("DRAFT");
  });

  it("truncates long search terms", () => {
    expect(parsePaperListFilters({ q: `  ${"x".repeat(200)}  ` }).q).toEqual(
      "x".repeat(120),
    );
  });

  it("reports whether any filter is active", () => {
    expect(hasPaperListFilters(emptyPaperListFilters)).toBe(false);
    expect(
      hasPaperListFilters({ ...emptyPaperListFilters, status: "DRAFT" }),
    ).toBe(true);
  });

  it("builds a tenant-scoped, soft-delete-aware where clause", () => {
    expect(paperListWhere("inst-1", emptyPaperListFilters)).toEqual({
      institutionId: "inst-1",
      deletedAt: null,
      AND: [{ OR: [{ examId: null }, { exam: { deletedAt: null } }] }],
    });
  });

  it("hides papers whose exam was deleted", () => {
    const where = paperListWhere("inst-1", emptyPaperListFilters);
    expect(where.AND).toContainEqual({
      OR: [{ examId: null }, { exam: { deletedAt: null } }],
    });
  });

  it("applies every filter", () => {
    const where = paperListWhere("inst-1", {
      status: "COMPLETE",
      classId: "class-1",
      examId: "exam-1",
      year: "2025",
      q: "physics",
    });

    expect(where).toMatchObject({
      institutionId: "inst-1",
      deletedAt: null,
    });
    expect(where.AND).toEqual([
      { OR: [{ examId: null }, { exam: { deletedAt: null } }] },
      { status: "COMPLETE" },
      { classId: "class-1" },
      { examId: "exam-1" },
      { title: { contains: "physics", mode: "insensitive" } },
      {
        OR: [
          { exam: { academicYear: "2025" } },
          {
            examId: null,
            createdAt: {
              gte: new Date(Date.UTC(2025, 0, 1)),
              lt: new Date(Date.UTC(2026, 0, 1)),
            },
          },
        ],
      },
    ]);
  });
});

describe("Bengali numerals", () => {
  it("maps every digit", () => {
    expect(toBengaliDigits("0123456789")).toBe("০১২৩৪৫৬৭৮৯");
  });

  it("leaves non-digits untouched", () => {
    expect(toBengaliDigits("1st 2nd")).toBe("১st ২nd");
  });

  it("formats numbers by numeral style", () => {
    expect(formatPrintNumber(42, "en")).toBe("42");
    expect(formatPrintNumber(42, "bn")).toBe("৪২");
    expect(formatPrintNumber("80", "bn")).toBe("৮০");
  });
});

describe("duration labels", () => {
  it("splits minutes into hours and minutes", () => {
    expect(formatPrintDuration(90, "en", "en")).toBe("1 hour 30 minutes");
    expect(formatPrintDuration(120, "en", "en")).toBe("2 hours");
    expect(formatPrintDuration(45, "en", "en")).toBe("45 minutes");
    expect(formatPrintDuration(1, "en", "en")).toBe("1 minute");
    expect(formatPrintDuration(0, "en", "en")).toBe("0 minutes");
  });

  it("uses Bengali words and digits", () => {
    expect(formatPrintDuration(90, "bn", "bn")).toBe("১ ঘণ্টা ৩০ মিনিট");
    expect(formatPrintDuration(45, "bn", "bn")).toBe("৪৫ মিনিট");
    expect(formatPrintDuration(120, "bn", "bn")).toBe("২ ঘণ্টা");
  });
});

describe("print options", () => {
  it("defaults to English labels, English numerals, no answers, watermark on", () => {
    expect(defaultPrintOptions).toEqual({
      answers: "none",
      labels: "en",
      numerals: "en",
      watermark: true,
      showLogo: false,
      showStudentBox: false,
      boldQuestionTitles: false,
      columns: 1,
      answerSheet: false,
      orientation: "portrait",
      pages: 0,
      printType: "general",
      pagesPerSheet: 1,
      paperSize: "A4",
      margin: "normal",
      fontSize: 11,
      optionStyle: "circle",
      cuttingGuide: false,
    });
  });

  it("parses a full query string", () => {
    expect(
      parsePrintOptions({
        answers: "separate",
        labels: "bn",
        numerals: "bn",
        watermark: "0",
        boldQuestionTitles: "1",
        columns: "2",
        answerSheet: "1",
        orientation: "landscape",
        pages: "2",
        printType: "booklet",
        pagesPerSheet: "2",
        paperSize: "Legal",
        margin: "narrow",
        fontSize: "14",
        optionStyle: "paren",
        cuttingGuide: "1",
      }),
    ).toEqual({
      answers: "separate",
      labels: "bn",
      numerals: "bn",
      watermark: false,
      showLogo: false,
      showStudentBox: false,
      boldQuestionTitles: true,
      columns: 2,
      answerSheet: true,
      orientation: "landscape",
      pages: 2,
      printType: "booklet",
      pagesPerSheet: 2,
      paperSize: "Legal",
      margin: "narrow",
      fontSize: 14,
      optionStyle: "paren",
      cuttingGuide: true,
    });
  });

  it("clamps font size between 6 and 20", () => {
    expect(parsePrintOptions({ fontSize: "4" }).fontSize).toBe(6);
    expect(parsePrintOptions({ fontSize: "32" }).fontSize).toBe(20);
    expect(parsePrintOptions({ fontSize: "abc" }).fontSize).toBe(11);
  });

  it("rejects out-of-range layout values", () => {
    expect(
      parsePrintOptions({
        columns: "9",
        pages: "-5",
        orientation: "diagonal",
        optionStyle: "square",
      }),
    ).toMatchObject({
      columns: 1,
      pages: 0,
      orientation: "portrait",
      optionStyle: "circle",
    });
    expect(parsePrintOptions({ pages: "50" }).pages).toBe(20);
  });

  it("falls back for invalid values", () => {
    expect(
      parsePrintOptions({
        answers: "everything",
        labels: "fr",
        numerals: "roman",
        watermark: "",
      }),
    ).toEqual(defaultPrintOptions);
  });

  it("accepts every false spelling for the watermark", () => {
    for (const value of ["0", "false", "off", "OFF"]) {
      expect(parsePrintOptions({ watermark: value }).watermark).toBe(false);
    }
    expect(parsePrintOptions({ watermark: "1" }).watermark).toBe(true);
  });

  it("takes the first value of an array parameter", () => {
    expect(parsePrintOptions({ answers: ["inline", "none"] }).answers).toBe(
      "inline",
    );
  });

  it("normalises unknown input to defaults", () => {
    expect(normalizePrintOptions(null)).toEqual(defaultPrintOptions);
    expect(normalizePrintOptions("inline")).toEqual(defaultPrintOptions);
    expect(normalizePrintOptions({ labels: "bn" })).toMatchObject({
      labels: "bn",
    });
  });

  it("serialises and re-parses without loss", () => {
    const options = {
      answers: "inline" as const,
      labels: "bn" as const,
      numerals: "bn" as const,
      watermark: false,
      showLogo: false,
      boldQuestionTitles: true,
      columns: 3 as const,
      answerSheet: true,
      orientation: "landscape" as const,
      pages: 1 as const,
      printType: "divided" as const,
      pagesPerSheet: 4 as const,
      paperSize: "Letter" as const,
      margin: "wide" as const,
      fontSize: 16,
      optionStyle: "parens" as const,
      showStudentBox: true,
      cuttingGuide: true,
    };
    const params = new URLSearchParams(printOptionsToQuery(options));
    expect(parsePrintOptions(Object.fromEntries(params))).toEqual(options);
  });
});

describe("signed tokens", () => {
  it("round-trips a print token", () => {
    const token = createSignedToken(
      {
        kind: "print",
        paperId: "paper-1",
        versionId: null,
        options: defaultPrintOptions,
      },
      60,
    );
    const payload = verifySignedToken<PrintTokenPayload>(token);
    expect(payload).toMatchObject({ kind: "print", paperId: "paper-1" });
    expect(payload?.exp).toBeGreaterThan(Date.now());
  });

  it("rejects a missing token", () => {
    expect(verifySignedToken(undefined)).toBeNull();
    expect(verifySignedToken("")).toBeNull();
  });

  it("rejects a tampered body", () => {
    const token = createSignedToken({ kind: "download", exportId: "a" }, 60);
    const [body, signature] = token.split(".");
    const forged = Buffer.from(
      JSON.stringify({ kind: "download", exportId: "b", exp: Date.now() + 60000 }),
    ).toString("base64url");
    expect(verifySignedToken(`${forged}.${signature}`)).toBeNull();
    expect(verifySignedToken(`${body}.${signature}x`)).toBeNull();
  });

  it("rejects an expired token", () => {
    const token = createSignedToken({ kind: "download", exportId: "a" }, -1);
    expect(verifySignedToken<DownloadTokenPayload>(token)).toBeNull();
  });

  it("rejects a malformed token", () => {
    expect(verifySignedToken("not-a-token")).toBeNull();
    expect(verifySignedToken("only-body")).toBeNull();
  });
});

const storageSuffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const storageKey = exportStorageKey("test-institution", `test-${storageSuffix}`);

afterAll(async () => {
  await rm(path.join(process.cwd(), "storage", "exports", "test-institution"), {
    recursive: true,
    force: true,
  });
});

describe("export storage", () => {
  it("names files per institution and export", () => {
    expect(exportStorageKey("inst-1", "exp-1")).toBe(
      "exports/inst-1/exp-1.pdf",
    );
  });

  it("writes and reads a file round-trip", async () => {
    const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    await writeExportFile(storageKey, bytes);
    expect(new Uint8Array(await readExportFile(storageKey))).toEqual(bytes);
  });

  it("refuses keys that escape the storage root", async () => {
    await expect(readExportFile("../outside.pdf")).rejects.toThrow(
      "Invalid export storage key.",
    );
    await expect(
      writeExportFile("../outside.pdf", new Uint8Array([1])),
    ).rejects.toThrow("Invalid export storage key.");
  });
});
