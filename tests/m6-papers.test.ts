import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import {
  canAccessPaper,
  paperScopeWhere,
  resolvePaperScope,
  resolveQuestionScope,
  type PaperViewer,
} from "@/lib/paper-access";
import {
  parseEditDraft,
  parsePaperSnapshot,
  parseVersionSnapshot,
} from "@/lib/paper-types";
import { clampItemMarks, findDuplicateQuestionIds, MAX_PAPER_ITEMS } from "@/lib/paper-utils";
import { draftFromPayload, validateQuestionDraft } from "@/lib/questions";
import { PERMISSIONS } from "@/lib/permissions";
import { tenantWhere } from "@/lib/tenant-scope";

describe("clampItemMarks", () => {
  it("rounds to the nearest half mark", () => {
    expect(clampItemMarks(2.26)).toBe(2.5);
    expect(clampItemMarks(2.24)).toBe(2);
    expect(clampItemMarks(7.75)).toBe(8);
  });

  it("clamps to the allowed range", () => {
    expect(clampItemMarks(0)).toBe(0.5);
    expect(clampItemMarks(-4)).toBe(0.5);
    expect(clampItemMarks(500)).toBe(100);
  });

  it("falls back to one mark for unusable input", () => {
    expect(clampItemMarks(null)).toBe(1);
    expect(clampItemMarks(undefined)).toBe(1);
    expect(clampItemMarks(Number.NaN)).toBe(1);
    expect(clampItemMarks(Number.POSITIVE_INFINITY)).toBe(1);
  });
});

describe("findDuplicateQuestionIds", () => {
  const item = (questionId: string, fingerprint: string | null) => ({
    questionId,
    snapshot: { fingerprint },
  });

  it("flags every item that shares a fingerprint", () => {
    expect(
      findDuplicateQuestionIds([
        item("q1", "same"),
        item("q2", "other"),
        item("q3", "same"),
      ]),
    ).toEqual(["q1", "q3"]);
  });

  it("does not flag a single edited fork", () => {
    expect(
      findDuplicateQuestionIds([item("q1", "edited"), item("q2", "original")]),
    ).toEqual([]);
  });

  it("ignores items without a fingerprint", () => {
    expect(
      findDuplicateQuestionIds([item("q1", null), item("q2", null)]),
    ).toEqual([]);
  });

  it("flags all three of a triple repeat", () => {
    expect(
      findDuplicateQuestionIds([
        item("q1", "same"),
        item("q2", "same"),
        item("q3", "same"),
      ]),
    ).toEqual(["q1", "q2", "q3"]);
  });
});

describe("paper limits", () => {
  it("caps a paper at 200 questions", () => {
    expect(MAX_PAPER_ITEMS).toBe(200);
  });
});

describe("draftFromPayload", () => {
  it("round-trips a sheet edit through draft validation", () => {
    const payload = {
      stem: "<p>Fill in the gaps.</p>",
      parts: [],
      passage: "<p><strong>Pritilata</strong> was born in 1) ………</p>",
      gapAnswers: ["Chittagong"],
    };
    const draft = draftFromPayload(payload);
    expect(draft?.type).toBe("CQ");
    const validated = draft ? validateQuestionDraft(draft) : null;
    expect(validated?.ok).toBe(true);
    if (validated?.ok && "passage" in validated.payload) {
      expect(validated.payload.passage).toBe(payload.passage);
      expect(validated.payload.stem).toBe(payload.stem);
    }
  });

  it("keeps every MCQ option and the marked answer", () => {
    const payload = {
      stem: "Pick one",
      options: ["a", "b", "c", "d"],
      correctIndex: 2,
      explanation: "because",
    };
    const draft = draftFromPayload(payload);
    const validated = draft ? validateQuestionDraft(draft) : null;
    expect(validated?.ok).toBe(true);
    if (validated?.ok && "options" in validated.payload) {
      expect(validated.payload.options).toEqual(payload.options);
      expect(validated.payload.correctIndex).toBe(2);
    }
  });

  it("leaves group payloads to their own editor", () => {
    expect(
      draftFromPayload({
        groupKind: "mcq",
        items: [],
        perItemMarks: 1,
        choose: null,
      }),
    ).toBeNull();
  });
});

describe("paper snapshots", () => {
  const snapshot = {
    questionId: "q1",
    type: "MCQ",
    language: "BN",
    marks: 1,
    payload: { stem: "প্রশ্ন", options: ["ক", "খ", "গ", "ঘ"], correctIndex: 0 },
    fingerprint: "fp",
    source: null,
    version: 2,
    classId: "class-1",
    subjectId: "subject-1",
    classSubjectId: "pair-1",
    chapterId: null,
    lessonId: null,
    institutionId: null,
    createdById: null,
    capturedAt: "2026-01-01T00:00:00.000Z",
  };

  it("keeps the edited-in-paper flag", () => {
    expect(parsePaperSnapshot(snapshot)?.editedInPaper).toBeUndefined();
    expect(
      parsePaperSnapshot({ ...snapshot, editedInPaper: true })?.editedInPaper,
    ).toBe(true);
    expect(
      parsePaperSnapshot({ ...snapshot, editedInPaper: "yes" })?.editedInPaper,
    ).toBeUndefined();
  });

  it("keeps both set names on a saved version", () => {
    const parsed = parseVersionSnapshot({
      paper: {
        title: "Class 6 Bengali",
        setName: "Set A",
        setNameBn: "ক সেট",
        paperType: "CQ",
      },
      items: [],
      savedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(parsed?.paper.setName).toBe("Set A");
    expect(parsed?.paper.setNameBn).toBe("ক সেট");
  });
});

describe("parseEditDraft", () => {
  it("keeps a well-formed draft", () => {
    const parsed = parseEditDraft({
      language: "BN",
      draft: {
        type: "CQ",
        language: "BN",
        stem: "লিখ",
        marks: 10,
        parts: [{ key: "a", text: "ক", marks: 5, kind: "text" }],
        source: "",
      },
    });

    expect(parsed?.language).toBe("BN");
    expect(parsed?.draft.type).toBe("CQ");
    expect(parsed?.draft.parts).toHaveLength(1);
    expect(parsed?.draft.parts[0].marks).toBe(5);
  });

  it("keeps the gap-fill passage and answers", () => {
    const parsed = parseEditDraft({
      language: "EN",
      draft: {
        type: "CQ",
        language: "EN",
        stem: "We live (a) ______ peace.",
        marks: 10,
        parts: [],
        source: "",
        passage: "with at a the dislike responsible to of privilege in",
        gapAnswers: ["in", "with", "", "of"],
      },
    });

    expect(parsed?.draft.passage).toContain("privilege");
    expect(parsed?.draft.gapAnswers).toEqual(["in", "with", "", "of"]);
  });

  it("rejects malformed drafts", () => {
    expect(parseEditDraft(null)).toBeNull();
    expect(parseEditDraft("draft")).toBeNull();
    expect(parseEditDraft({ draft: { type: "ESSAY" } })).toBeNull();
    expect(parseEditDraft({})).toBeNull();
  });

  it("keeps the shape when fields are missing", () => {
    const parsed = parseEditDraft({ draft: { type: "MCQ" } });
    expect(parsed?.draft.stem).toBe("");
    expect(parsed?.draft.options).toEqual([]);
    expect(parsed?.draft.marks).toBeNull();
  });
});

describe("paper permissions", () => {
  const viewer: PaperViewer = {
    userId: "user-1",
    institutionId: "inst-a",
    isPlatformAdmin: false,
    assignments: [{ classId: "class-bn", subjectId: "subject-bn" }],
  };

  const base = {
    createdById: null,
    classId: "class-bn",
    subjectId: "subject-bn",
  };

  it("gives platform admins full scope", () => {
    expect(
      resolvePaperScope(
        { ...viewer, isPlatformAdmin: true },
        undefined,
        PERMISSIONS.paperView,
      ),
    ).toBe("ALL");
    expect(
      resolveQuestionScope({ ...viewer, isPlatformAdmin: true }, undefined),
    ).toBe("ALL");
  });

  it("reads the membership scope for the permission key", () => {
    expect(
      resolvePaperScope(
        viewer,
        { [PERMISSIONS.paperUpdate]: "OWN" },
        PERMISSIONS.paperUpdate,
      ),
    ).toBe("OWN");
    expect(
      resolvePaperScope(viewer, {}, PERMISSIONS.paperUpdate),
    ).toBeNull();
  });

  it("never allows a paper from another institution", () => {
    const foreign = {
      ...base,
      institutionId: "inst-b",
      createdById: viewer.userId,
    };
    expect(canAccessPaper(viewer, "ALL", foreign)).toBe(false);
    expect(canAccessPaper(viewer, "OWN", foreign)).toBe(false);
    expect(canAccessPaper(viewer, "ASSIGNED", foreign)).toBe(false);
  });

  it("scopes OWN to the creator and ASSIGNED to the taught subject", () => {
    const own = { ...base, institutionId: "inst-a", createdById: "user-1" };
    const assigned = { ...base, institutionId: "inst-a", createdById: "user-2" };
    const someoneElses = {
      ...base,
      institutionId: "inst-a",
      createdById: "user-2",
      classId: "class-math",
      subjectId: "subject-math",
    };

    expect(canAccessPaper(viewer, "ALL", someoneElses)).toBe(true);
    expect(canAccessPaper(viewer, "OWN", own)).toBe(true);
    expect(canAccessPaper(viewer, "OWN", assigned)).toBe(false);
    expect(canAccessPaper(viewer, "ASSIGNED", assigned)).toBe(true);
    expect(canAccessPaper(viewer, "ASSIGNED", someoneElses)).toBe(false);
    expect(canAccessPaper(viewer, null, own)).toBe(false);
  });

  it("gives no ASSIGNED access without teaching assignments", () => {
    const assigned = { ...base, institutionId: "inst-a", createdById: "user-2" };
    expect(
      canAccessPaper({ ...viewer, assignments: [] }, "ASSIGNED", assigned),
    ).toBe(false);
  });

  it("builds the list filter for each scope", () => {
    expect(paperScopeWhere(viewer, "ALL")).toEqual({});
    expect(paperScopeWhere(viewer, "OWN")).toEqual({ createdById: "user-1" });
    expect(paperScopeWhere(viewer, "ASSIGNED")).toEqual({
      OR: [
        { createdById: "user-1" },
        { classId: "class-bn", subjectId: "subject-bn" },
      ],
    });
    expect(paperScopeWhere(viewer, null)).toEqual({ id: { in: [] } });
  });
});

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const state: {
  schoolAId: string;
  schoolBId: string;
  classId: string;
  subjectId: string;
  paperAId: string;
  paperBId: string;
} = {} as never;

beforeAll(async () => {
  const [schoolA, schoolB] = await Promise.all([
    db.institution.create({
      data: {
        name: `Paper Tenant A ${suffix}`,
        slug: `paper-tenant-a-${suffix}`,
        code: `PT-A-${suffix}`,
        type: "SCHOOL",
      },
    }),
    db.institution.create({
      data: {
        name: `Paper Tenant B ${suffix}`,
        slug: `paper-tenant-b-${suffix}`,
        code: `PT-B-${suffix}`,
        type: "SCHOOL",
      },
    }),
  ]);

  const [klass, subject] = await Promise.all([
    db.class.upsert({
      where: { level: 990 },
      update: {},
      create: { name: `Test Class ${suffix}`, nameBn: "পরীক্ষা", level: 990 },
    }),
    db.subject.upsert({
      where: { code: `TP-${suffix}` },
      update: {},
      create: { name: `Test Subject ${suffix}`, nameBn: "বিষয়", code: `TP-${suffix}` },
    }),
  ]);

  const [paperA, paperB] = await Promise.all([
    db.paper.create({
      data: {
        institutionId: schoolA.id,
        classId: klass.id,
        subjectId: subject.id,
        title: `Isolation Paper A ${suffix}`,
        paperType: "CQ",
        createdById: null,
      },
    }),
    db.paper.create({
      data: {
        institutionId: schoolB.id,
        classId: klass.id,
        subjectId: subject.id,
        title: `Isolation Paper B ${suffix}`,
        paperType: "CQ",
        createdById: null,
      },
    }),
  ]);

  Object.assign(state, {
    schoolAId: schoolA.id,
    schoolBId: schoolB.id,
    classId: klass.id,
    subjectId: subject.id,
    paperAId: paperA.id,
    paperBId: paperB.id,
  });
});

afterAll(async () => {
  const institutionIds = [state.schoolAId, state.schoolBId].filter(Boolean);
  if (institutionIds.length) {
    await db.paper.deleteMany({ where: { institutionId: { in: institutionIds } } });
    await db.institution.deleteMany({ where: { id: { in: institutionIds } } });
  }
  if (state.subjectId) {
    await db.subject.deleteMany({ where: { id: state.subjectId } });
  }
  await db.$disconnect();
});

describe("tenant isolation: papers", () => {
  it("lists only the active institution's papers", async () => {
    const papers = await db.paper.findMany({
      where: { ...tenantWhere(state.schoolAId), deletedAt: null },
      select: { id: true },
    });

    const ids = papers.map((paper) => paper.id);
    expect(ids).toContain(state.paperAId);
    expect(ids).not.toContain(state.paperBId);
  });

  it("cannot load another institution's paper by id", async () => {
    const crossTenant = await db.paper.findFirst({
      where: { id: state.paperBId, ...tenantWhere(state.schoolAId) },
    });

    expect(crossTenant).toBeNull();
  });

  it("cannot update another institution's paper", async () => {
    const result = await db.paper.updateMany({
      where: { id: state.paperBId, ...tenantWhere(state.schoolAId) },
      data: { title: "hijacked" },
    });

    const untouched = await db.paper.findUniqueOrThrow({
      where: { id: state.paperBId },
      select: { title: true },
    });

    expect(result.count).toBe(0);
    expect(untouched.title).toContain("Isolation Paper B");
  });

  it("cannot delete another institution's paper", async () => {
    const result = await db.paper.updateMany({
      where: { id: state.paperBId, ...tenantWhere(state.schoolAId) },
      data: { deletedAt: new Date() },
    });

    const untouched = await db.paper.findUniqueOrThrow({
      where: { id: state.paperBId },
      select: { deletedAt: true },
    });

    expect(result.count).toBe(0);
    expect(untouched.deletedAt).toBeNull();
  });
});
