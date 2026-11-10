import { describe, expect, it } from "vitest";

import {
  categorySpec,
  deletePlan,
  expandSelection,
  writePlan,
} from "@/lib/backup/categories";
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  isSafeMediaKey,
  parseHeader,
  parseLine,
} from "@/lib/backup/format";

function header(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    t: "meta",
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    scope: "INSTITUTION",
    createdAt: "2026-01-01T00:00:00.000Z",
    institution: { id: "inst-1", name: "M20 School" },
    categories: ["questions"],
    counts: { questions: 0 },
    ...overrides,
  });
}

function questionRow(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    t: "row",
    c: "questions",
    m: "question",
    v: {
      id: "q-1",
      classId: "c-1",
      subjectId: "s-1",
      classSubjectId: "cs-1",
      type: "MCQ",
      payload: {},
      ...overrides,
    },
  });
}

describe("backup header", () => {
  it("accepts an institute header that names its institute", () => {
    const result = parseHeader(header());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.header.scope).toBe("INSTITUTION");
      expect(result.header.institution?.id).toBe("inst-1");
    }
  });

  it("accepts a platform header with no institute", () => {
    const result = parseHeader(header({ scope: "PLATFORM", institution: null }));
    expect(result.ok).toBe(true);
  });

  it("rejects another product's file", () => {
    const result = parseHeader(header({ format: "some-other-backup" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/format/i);
  });

  it("rejects a newer format version", () => {
    const result = parseHeader(header({ version: BACKUP_VERSION + 1 }));
    expect(result.ok).toBe(false);
  });

  it("rejects an institute header with no institute", () => {
    const result = parseHeader(header({ institution: null }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/must name its institute/);
  });

  it("rejects a category this app does not know", () => {
    const result = parseHeader(header({ categories: ["questions", "payroll"] }));
    expect(result.ok).toBe(false);
  });

  it("rejects a file that does not start with a header", () => {
    const result = parseHeader(
      JSON.stringify({ t: "end", rows: 0, mediaBytes: 0, counts: {} }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/does not start with a backup header/);
  });
});

describe("backup rows", () => {
  it("accepts a complete question row", () => {
    const result = parseLine(questionRow());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.line.type).toBe("row");
      expect(result.line.type === "row" && result.line.model).toBe("question");
    }
  });

  it("rejects a model that is not in the registry", () => {
    const result = parseLine(
      JSON.stringify({
        t: "row",
        c: "questions",
        m: "Question",
        v: { id: "x" },
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/Unknown backup model/);
  });

  it("rejects a row with no value object", () => {
    const result = parseLine(
      JSON.stringify({ t: "row", c: "questions", m: "question" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/missing its value/);
  });

  it("rejects a row missing a required column", () => {
    const parsed = JSON.parse(questionRow()) as { v: Record<string, unknown> };
    delete parsed.v.payload;
    const result = parseLine(JSON.stringify(parsed));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/missing required field "payload"/);
  });

  it("rejects an unknown model", () => {
    const result = parseLine(
      JSON.stringify({
        t: "row",
        c: "questions",
        m: "Payroll",
        v: { id: "x" },
      }),
    );
    expect(result.ok).toBe(false);
  });

  it("rejects a row carrying a password hash", () => {
    const result = parseLine(questionRow({ passwordHash: "scrypt$…" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/forbidden field: passwordHash/);
  });

  it("rejects a user line carrying a password hash", () => {
    const result = parseLine(
      JSON.stringify({
        t: "user",
        v: {
          id: "u-1",
          name: "Rahim",
          email: "rahim@example.com",
          phone: null,
          passwordHash: "scrypt$…",
        },
      }),
    );
    expect(result.ok).toBe(false);
  });

  it("rejects unknown record types and broken JSON", () => {
    expect(parseLine('{"t":"surprise"}').ok).toBe(false);
    expect(parseLine("{not json").ok).toBe(false);
    expect(parseLine("   ").ok).toBe(false);
  });
});

describe("media paths", () => {
  it("accepts the three upload folders", () => {
    expect(isSafeMediaKey("questions/1712-ab34.png")).toBe(true);
    expect(isSafeMediaKey("institutions/logo.png")).toBe(true);
    expect(isSafeMediaKey("books/pages/12.jpg")).toBe(true);
  });

  it("rejects traversal, absolute paths and other folders", () => {
    expect(isSafeMediaKey("../questions/a.png")).toBe(false);
    expect(isSafeMediaKey("questions/../../etc/passwd")).toBe(false);
    expect(isSafeMediaKey("/etc/passwd")).toBe(false);
    expect(isSafeMediaKey("questions\\a.png")).toBe(false);
    expect(isSafeMediaKey("secrets/a.png")).toBe(false);
    expect(isSafeMediaKey("questions/")).toBe(false);
  });

  it("rejects an unsafe path inside a media line", () => {
    const result = parseLine(
      JSON.stringify({
        t: "media",
        key: "../questions/a.png",
        mimeType: "image/png",
        sha256: "abc",
        data: "",
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/Unsafe media path/);
  });
});

describe("category selection", () => {
  it("pulls a category's dependencies in", () => {
    const picked = expandSelection("INSTITUTION", ["papers"]);
    expect(picked).toEqual(["questions", "exams", "papers"]);
    expect(categorySpec("papers").dependsOn).toEqual(["questions", "exams"]);
  });

  it("closes transitively for platform books", () => {
    const picked = expandSelection("PLATFORM", ["books"]);
    expect(picked).toEqual(["taxonomy", "books"]);
  });

  it("never lets an institute selection hold a platform category", () => {
    expect(expandSelection("INSTITUTION", ["books"])).toEqual([]);
    expect(expandSelection("INSTITUTION", ["institutions", "questions"])).toEqual([
      "questions",
    ]);
  });

  it("writes parents before children and deletes in reverse", () => {
    const writes = writePlan("INSTITUTION", ["papers"]).map((entry) => entry.model);
    expect(writes.indexOf("question")).toBeLessThan(writes.indexOf("paper"));
    expect(writes.indexOf("paperSection")).toBeLessThan(writes.indexOf("paperItem"));

    const deletes = deletePlan("INSTITUTION", ["papers"]).map((entry) => entry.model);
    expect(deletes).toEqual([...writes].reverse());
  });
});
