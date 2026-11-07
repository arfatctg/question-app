import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import {
  emptyLibraryFilters,
  libraryWhere,
  listLibraryQuestions,
  parseLibraryFilters,
  type LibraryFilters,
} from "@/lib/library-queries";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const state: {
  schoolAId: string;
  schoolBId: string;
  classId: string;
  subjectId: string;
  classSubjectId: string;
  ownIds: string[];
  forkedId: string;
  globalId: string;
  deletedId: string;
  otherTenantId: string;
  paperId: string;
} = {} as never;

const base = () => ({
  classId: state.classId,
  subjectId: state.subjectId,
  classSubjectId: state.classSubjectId,
  type: "CQ" as const,
  status: "PUBLISHED" as const,
  payload: {
    stem: "<p>Explain the water cycle.</p>",
    parts: [{ key: "a", text: "<p>Define it.</p>", marks: 2, answer: "" }],
  },
});

function filters(overrides: Partial<LibraryFilters> = {}): LibraryFilters {
  return { ...emptyLibraryFilters("CQ"), ...overrides };
}

beforeAll(async () => {
  const [schoolA, schoolB] = await Promise.all([
    db.institution.create({
      data: {
        name: `Library Tenant A ${suffix}`,
        slug: `library-a-${suffix}`,
        code: `LB-A-${suffix}`,
        type: "SCHOOL",
      },
    }),
    db.institution.create({
      data: {
        name: `Library Tenant B ${suffix}`,
        slug: `library-b-${suffix}`,
        code: `LB-B-${suffix}`,
        type: "SCHOOL",
      },
    }),
  ]);
  state.schoolAId = schoolA.id;
  state.schoolBId = schoolB.id;

  const klass = await db.class.create({
    data: { name: `Library Class ${suffix}`, nameBn: "গ্রন্থাগার", level: 992 },
  });
  const subject = await db.subject.create({
    data: { name: `Library Subject ${suffix}`, nameBn: "বিষয়", code: `LS-${suffix}` },
  });
  const classSubject = await db.classSubject.create({
    data: { classId: klass.id, subjectId: subject.id },
  });
  state.classId = klass.id;
  state.subjectId = subject.id;
  state.classSubjectId = classSubject.id;

  const global = await db.question.create({
    data: { ...base(), institutionId: null, status: "PUBLISHED" },
  });
  state.globalId = global.id;

  state.ownIds = [];
  for (let index = 0; index < 14; index += 1) {
    const question = await db.question.create({
      data: {
        ...base(),
        institutionId: schoolA.id,
        source: index === 0 ? "Board 2024" : null,
        difficulty: index === 0 ? "HARD" : null,
      },
    });
    state.ownIds.push(question.id);
    // Give every row a distinct timestamp so the cursor stays unambiguous.
    const stamp = new Date(Date.UTC(2026, 0, 1, 0, index, 0));
    await db.question.update({
      where: { id: question.id },
      data: { updatedAt: stamp },
    });
  }

  const forked = await db.question.create({
    data: {
      ...base(),
      institutionId: schoolA.id,
      originQuestionId: global.id,
      source: "Global bank copy",
    },
  });
  state.forkedId = forked.id;

  const deleted = await db.question.create({
    data: { ...base(), institutionId: schoolA.id, deletedAt: new Date() },
  });
  state.deletedId = deleted.id;

  const other = await db.question.create({
    data: { ...base(), institutionId: schoolB.id },
  });
  state.otherTenantId = other.id;

  const paper = await db.paper.create({
    data: {
      institutionId: schoolA.id,
      classId: klass.id,
      subjectId: subject.id,
      title: `Library Paper ${suffix}`,
      paperType: "CQ",
    },
  });
  state.paperId = paper.id;
  await db.paperItem.create({
    data: { paperId: paper.id, questionId: state.ownIds[1], position: 1, marks: 2 },
  });
});

afterAll(async () => {
  await db.paperItem.deleteMany({ where: { paperId: state.paperId } });
  await db.paper.delete({ where: { id: state.paperId } });
  await db.question.deleteMany({ where: { classSubjectId: state.classSubjectId } });
  await db.classSubject.delete({ where: { id: state.classSubjectId } });
  await db.class.delete({ where: { id: state.classId } });
  await db.subject.delete({ where: { id: state.subjectId } });
  await db.institution.deleteMany({
    where: { id: { in: [state.schoolAId, state.schoolBId] } },
  });
  await db.$disconnect();
});

describe("parseLibraryFilters", () => {
  it("defaults to the institution's own MCQ questions", () => {
    expect(parseLibraryFilters({})).toMatchObject({
      type: "MCQ",
      origin: "mine",
      trash: false,
    });
  });

  it("whitelists origin, type, difficulty and clamps the search term", () => {
    const parsed = parseLibraryFilters({
      type: "cq",
      origin: "somewhere",
      difficulty: "impossible",
      q: "x".repeat(200),
      trash: "1",
    });
    expect(parsed.type).toBe("CQ");
    expect(parsed.origin).toBe("mine");
    expect(parsed.difficulty).toBe("");
    expect(parsed.q).toHaveLength(120);
    expect(parsed.trash).toBe(true);
  });

  it("reads the forked and global origins", () => {
    expect(parseLibraryFilters({ origin: "forked" }).origin).toBe("forked");
    expect(parseLibraryFilters({ origin: "global" }).origin).toBe("global");
  });
});

describe("libraryWhere", () => {
  const scope = (overrides: Partial<LibraryFilters> = {}) =>
    libraryWhere({
      institutionId: state.schoolAId,
      userId: "someone",
      questionScope: "ALL",
      filters: filters(overrides),
    });

  it("limits the default view to the tenant's live questions", () => {
    expect(scope()).toMatchObject({
      institutionId: state.schoolAId,
      type: "CQ",
      deletedAt: null,
    });
    expect(scope().originQuestionId).toBeUndefined();
  });

  it("shows only published global rows under the global origin", () => {
    expect(scope({ origin: "global" })).toMatchObject({
      institutionId: null,
      status: "PUBLISHED",
    });
  });

  it("shows only forks under the forked origin", () => {
    expect(scope({ origin: "forked" })).toMatchObject({
      institutionId: state.schoolAId,
      originQuestionId: { not: null },
    });
  });

  it("flips to deleted rows for the trash view", () => {
    expect(scope({ trash: true })).toMatchObject({
      institutionId: state.schoolAId,
      deletedAt: { not: null },
    });
  });

  it("narrows to the viewer's own rows for owner-scoped permissions", () => {
    const where = libraryWhere({
      institutionId: state.schoolAId,
      userId: "teacher-1",
      questionScope: "OWN",
      filters: filters(),
    });
    expect(where.createdById).toBe("teacher-1");
  });

  it("applies the taxonomy, difficulty, search and date filters", () => {
    const where = scope({
      classId: "class-1",
      subjectId: "subject-1",
      lessonId: "lesson-1",
      difficulty: "HARD",
      q: "cycle",
      from: "2026-01-01",
      to: "2026-01-31",
    });
    expect(where).toMatchObject({
      classId: "class-1",
      subjectId: "subject-1",
      lessonId: "lesson-1",
      difficulty: "HARD",
      searchText: { contains: "cycle", mode: "insensitive" },
    });
    expect(where.createdAt).toEqual({
      gte: new Date("2026-01-01T00:00:00.000Z"),
      lte: new Date("2026-01-31T23:59:59.999Z"),
    });
  });

  it("ignores malformed dates", () => {
    expect(scope({ from: "yesterday" }).createdAt).toBeUndefined();
  });
});

describe("listLibraryQuestions", () => {
  const list = (overrides: Partial<LibraryFilters> = {}, limit?: number) =>
    listLibraryQuestions({
      institutionId: state.schoolAId,
      userId: "someone",
      questionScope: "ALL",
      filters: filters(overrides),
      limit,
    });

  it("never returns another tenant's questions or the global bank", async () => {
    const page = await list({}, 40);
    const ids = page.items.map((item) => item.id);
    expect(ids).not.toContain(state.otherTenantId);
    expect(ids).not.toContain(state.globalId);
    expect(ids).not.toContain(state.deletedId);
    expect(page.total).toBe(state.ownIds.length + 1);
  });

  it("returns the global bank only through the global origin", async () => {
    const page = await list({ origin: "global" }, 40);
    const ids = page.items.map((item) => item.id);
    expect(ids).toContain(state.globalId);
    expect(ids).not.toContain(state.ownIds[0]);
    expect(ids).not.toContain(state.otherTenantId);
    expect(page.items.every((item) => item.isGlobal && item.status === "PUBLISHED")).toBe(
      true,
    );
  });

  it("returns custom copies only through the forked origin", async () => {
    const page = await list({ origin: "forked" });
    expect(page.items.map((item) => item.id)).toEqual([state.forkedId]);
  });

  it("returns soft-deleted questions only through the trash view", async () => {
    const page = await list({ trash: true });
    expect(page.items.map((item) => item.id)).toEqual([state.deletedId]);
  });

  it("pages with a stable cursor and no duplicates", async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let round = 0; round < 5; round += 1) {
      const page = await listLibraryQuestions({
        institutionId: state.schoolAId,
        userId: "someone",
        questionScope: "ALL",
        filters: filters(),
        cursor,
        limit: 4,
      });
      seen.push(...page.items.map((item) => item.id));
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toHaveLength(state.ownIds.length + 1);
  });

  it("counts the papers a question is used in", async () => {
    const page = await list({}, 40);
    const used = page.items.find((item) => item.id === state.ownIds[1]);
    const unused = page.items.find((item) => item.id === state.ownIds[2]);
    expect(used?.paperCount).toBe(1);
    expect(unused?.paperCount).toBe(0);
  });

  it("carries the taxonomy and fork provenance the UI renders", async () => {
    const page = await list({ origin: "forked" });
    expect(page.items[0]).toMatchObject({
      isGlobal: false,
      originQuestionId: state.globalId,
      className: `Library Class ${suffix}`,
      subjectName: `Library Subject ${suffix}`,
      source: "Global bank copy",
    });
  });
});
