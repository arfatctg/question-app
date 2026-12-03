import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PermissionScope } from "@prisma/client";
import { db } from "@/lib/db";
import {
  canAccessExam,
  examScopeWhere,
  resolveExamScope,
  type ExamViewer,
  type TeachingPair,
} from "@/lib/exam-access";
import { libraryWhere } from "@/lib/library-queries";
import {
  canAccessPaper,
  paperScopeWhere,
  resolvePaperScope,
  type PaperOwnership,
  type PaperViewer,
} from "@/lib/paper-access";
import { questionVisibilityWhere } from "@/lib/paper-queries";
import { PERMISSIONS } from "@/lib/permissions";
import { assertTenantOwned, TenantIsolationError } from "@/lib/tenant-scope";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const ALL: PermissionScope = "ALL";
const OWN: PermissionScope = "OWN";
const ASSIGNED: PermissionScope = "ASSIGNED";

const state: {
  schoolAId: string;
  schoolBId: string;
  userA1Id: string;
  userA2Id: string;
  userBId: string;
  classId: string;
  subjectId: string;
  classSubjectId: string;
  membershipA1Id: string;
  membershipA2Id: string;
  otherClassId: string;
  otherSubjectId: string;
  paperA1Id: string;
  paperA2Id: string;
  paperAssignedId: string;
  paperMathId: string;
  paperBId: string;
  examAId: string;
  examAssignedId: string;
  examBId: string;
  questionA1Id: string;
  questionA2Id: string;
  questionBId: string;
  questionGlobalPublishedId: string;
  questionGlobalDraftId: string;
  forkAId: string;
  exportAId: string;
  exportBId: string;
} = {} as never;

function viewer(
  userId: string,
  institutionId: string,
  assignments: TeachingPair[] = [],
): PaperViewer & ExamViewer {
  return { userId, institutionId, isPlatformAdmin: false, assignments };
}

beforeAll(async () => {
  const taxonomy = await db.classSubject.findFirstOrThrow({
    select: { id: true, classId: true, subjectId: true },
  });

  const [schoolA, schoolB] = await Promise.all([
    db.institution.create({
      data: {
        name: `M11 Isolation A ${suffix}`,
        slug: `m11-isolation-a-${suffix}`,
        code: `M11-A-${suffix}`,
        type: "SCHOOL",
      },
    }),
    db.institution.create({
      data: {
        name: `M11 Isolation B ${suffix}`,
        slug: `m11-isolation-b-${suffix}`,
        code: `M11-B-${suffix}`,
        type: "SCHOOL",
      },
    }),
  ]);

  const [userA1, userA2, userB] = await Promise.all([
    db.user.create({
      data: { name: "M11 Teacher A1", email: `m11-a1-${suffix}@test.local` },
    }),
    db.user.create({
      data: { name: "M11 Teacher A2", email: `m11-a2-${suffix}@test.local` },
    }),
    db.user.create({
      data: { name: "M11 Teacher B", email: `m11-b-${suffix}@test.local` },
    }),
  ]);

  const questionBase = {
    classId: taxonomy.classId,
    subjectId: taxonomy.subjectId,
    classSubjectId: taxonomy.id,
    type: "MCQ" as const,
    payload: { stem: "M11 isolation fixture" },
  };

  const [
    questionA1,
    questionA2,
    questionB,
    questionGlobalPublished,
    questionGlobalDraft,
  ] = await Promise.all([
    db.question.create({
      data: {
        ...questionBase,
        institutionId: schoolA.id,
        createdById: userA1.id,
        status: "PUBLISHED",
      },
    }),
    db.question.create({
      data: {
        ...questionBase,
        institutionId: schoolA.id,
        createdById: userA2.id,
        status: "PUBLISHED",
      },
    }),
    db.question.create({
      data: {
        ...questionBase,
        institutionId: schoolB.id,
        createdById: userB.id,
        status: "PUBLISHED",
      },
    }),
    db.question.create({
      data: { ...questionBase, institutionId: null, status: "PUBLISHED" },
    }),
    db.question.create({
      data: { ...questionBase, institutionId: null, status: "DRAFT" },
    }),
  ]);

  const forkA = await db.question.create({
    data: {
      ...questionBase,
      institutionId: schoolA.id,
      createdById: userA1.id,
      status: "DRAFT",
      originQuestionId: questionGlobalPublished.id,
    },
  });

  const [examA, examAssigned, examB] = await Promise.all([
    db.exam.create({
      data: {
        institutionId: schoolA.id,
        name: `M11 Exam A ${suffix}`,
        createdById: userA1.id,
      },
    }),
    db.exam.create({
      data: {
        institutionId: schoolA.id,
        name: `M11 Exam Assigned ${suffix}`,
        createdById: userA1.id,
      },
    }),
    db.exam.create({
      data: {
        institutionId: schoolB.id,
        name: `M11 Exam B ${suffix}`,
        createdById: userB.id,
      },
    }),
  ]);

  await db.examSlot.create({
    data: {
      examId: examAssigned.id,
      classId: taxonomy.classId,
      subjectId: taxonomy.subjectId,
      paperType: "MCQ",
    },
  });

  const paperBase = {
    classId: taxonomy.classId,
    subjectId: taxonomy.subjectId,
    paperType: "MCQ" as const,
  };

  const [otherClass, otherSubject] = await Promise.all([
    db.class.findFirstOrThrow({
      where: { id: { not: taxonomy.classId } },
      select: { id: true },
    }),
    db.subject.findFirstOrThrow({
      where: { id: { not: taxonomy.subjectId } },
      select: { id: true },
    }),
  ]);

  const [paperA1, paperA2, paperAssigned, paperMath, paperB] = await Promise.all([
    db.paper.create({
      data: {
        ...paperBase,
        institutionId: schoolA.id,
        examId: examA.id,
        title: `M11 Paper A1 ${suffix}`,
        createdById: userA1.id,
      },
    }),
    db.paper.create({
      data: {
        ...paperBase,
        institutionId: schoolA.id,
        examId: examA.id,
        title: `M11 Paper A2 ${suffix}`,
        createdById: userA2.id,
      },
    }),
    db.paper.create({
      data: {
        ...paperBase,
        institutionId: schoolA.id,
        examId: examAssigned.id,
        title: `M11 Paper Assigned ${suffix}`,
        createdById: userA1.id,
      },
    }),
    db.paper.create({
      data: {
        classId: otherClass.id,
        subjectId: otherSubject.id,
        paperType: "MCQ",
        institutionId: schoolA.id,
        examId: examA.id,
        title: `M11 Paper Other subject ${suffix}`,
        createdById: userA1.id,
      },
    }),
    db.paper.create({
      data: {
        ...paperBase,
        institutionId: schoolB.id,
        examId: examB.id,
        title: `M11 Paper B ${suffix}`,
        createdById: userB.id,
      },
    }),
  ]);

  const [membershipA1, membershipA2] = await Promise.all([
    db.membership.create({
      data: {
        userId: userA1.id,
        institutionId: schoolA.id,
        status: "ACTIVE",
      },
    }),
    db.membership.create({
      data: {
        userId: userA2.id,
        institutionId: schoolA.id,
        status: "ACTIVE",
      },
    }),
  ]);

  await db.teachingAssignment.create({
    data: {
      membershipId: membershipA2.id,
      classId: taxonomy.classId,
      subjectId: taxonomy.subjectId,
    },
  });

  const [exportA, exportB] = await Promise.all([
    db.paperExport.create({
      data: {
        institutionId: schoolA.id,
        paperId: paperA1.id,
        status: "READY",
        requestedById: userA1.id,
      },
    }),
    db.paperExport.create({
      data: {
        institutionId: schoolB.id,
        paperId: paperB.id,
        status: "READY",
        requestedById: userB.id,
      },
    }),
  ]);

  Object.assign(state, {
    schoolAId: schoolA.id,
    schoolBId: schoolB.id,
    userA1Id: userA1.id,
    userA2Id: userA2.id,
    userBId: userB.id,
    classId: taxonomy.classId,
    subjectId: taxonomy.subjectId,
    classSubjectId: taxonomy.id,
    membershipA1Id: membershipA1.id,
    membershipA2Id: membershipA2.id,
    otherClassId: otherClass.id,
    otherSubjectId: otherSubject.id,
    paperA1Id: paperA1.id,
    paperA2Id: paperA2.id,
    paperAssignedId: paperAssigned.id,
    paperMathId: paperMath.id,
    paperBId: paperB.id,
    examAId: examA.id,
    examAssignedId: examAssigned.id,
    examBId: examB.id,
    questionA1Id: questionA1.id,
    questionA2Id: questionA2.id,
    questionBId: questionB.id,
    questionGlobalPublishedId: questionGlobalPublished.id,
    questionGlobalDraftId: questionGlobalDraft.id,
    forkAId: forkA.id,
    exportAId: exportA.id,
    exportBId: exportB.id,
  });
});

afterAll(async () => {
  const institutionIds = [state.schoolAId, state.schoolBId].filter(Boolean);
  const userIds = [state.userA1Id, state.userA2Id, state.userBId].filter(Boolean);
  const questionIds = [
    state.questionA1Id,
    state.questionA2Id,
    state.questionBId,
    state.questionGlobalPublishedId,
    state.questionGlobalDraftId,
    state.forkAId,
  ].filter(Boolean);
  const examIds = [state.examAId, state.examAssignedId, state.examBId].filter(
    Boolean,
  );

  if (institutionIds.length) {
    await db.paperExport.deleteMany({
      where: { institutionId: { in: institutionIds } },
    });
    await db.paper.deleteMany({
      where: { institutionId: { in: institutionIds } },
    });
    await db.teachingAssignment.deleteMany({
      where: { membership: { institutionId: { in: institutionIds } } },
    });
    await db.membership.deleteMany({
      where: { institutionId: { in: institutionIds } },
    });
  }
  if (examIds.length) {
    await db.exam.deleteMany({ where: { id: { in: examIds } } });
  }
  if (questionIds.length) {
    await db.question.deleteMany({ where: { id: { in: questionIds } } });
  }
  if (userIds.length) {
    await db.user.deleteMany({ where: { id: { in: userIds } } });
  }
  if (institutionIds.length) {
    await db.institution.deleteMany({ where: { id: { in: institutionIds } } });
  }

  await db.$disconnect();
});

const paperSelect = {
  institutionId: true,
  createdById: true,
  classId: true,
  subjectId: true,
} as const;

function paperOwnership(paper: {
  institutionId: string;
  createdById: string | null;
  classId: string;
  subjectId: string;
}): PaperOwnership {
  return paper;
}

async function assignmentsOf(membershipId: string): Promise<TeachingPair[]> {
  return db.teachingAssignment.findMany({
    where: { membershipId },
    select: { classId: true, subjectId: true },
  });
}

describe("paper access", () => {
  it("denies another institution's paper even with ALL scope", async () => {
    const foreign = await db.paper.findUniqueOrThrow({
      where: { id: state.paperBId },
      select: paperSelect,
    });

    expect(
      canAccessPaper(viewer(state.userA1Id, state.schoolAId), ALL, foreign),
    ).toBe(false);
  });

  it("lets OWN scope reach only papers the viewer created", async () => {
    const [own, other] = await Promise.all([
      db.paper.findUniqueOrThrow({
        where: { id: state.paperA1Id },
        select: paperSelect,
      }),
      db.paper.findUniqueOrThrow({
        where: { id: state.paperA2Id },
        select: paperSelect,
      }),
    ]);

    const asA1 = viewer(state.userA1Id, state.schoolAId);
    expect(canAccessPaper(asA1, OWN, paperOwnership(own))).toBe(true);
    expect(canAccessPaper(asA1, OWN, paperOwnership(other))).toBe(false);
  });

  it("lets ASSIGNED scope reach the subjects a teacher is assigned", async () => {
    const assigned = await db.paper.findUniqueOrThrow({
      where: { id: state.paperAssignedId },
      select: paperSelect,
    });
    const assignments = await assignmentsOf(state.membershipA2Id);

    const asA2 = viewer(state.userA2Id, state.schoolAId, assignments);
    expect(canAccessPaper(asA2, ASSIGNED, paperOwnership(assigned))).toBe(true);
    const asA1 = viewer(state.userA1Id, state.schoolAId);
    expect(canAccessPaper(asA1, ASSIGNED, paperOwnership(assigned))).toBe(true);
    expect(
      canAccessPaper(
        viewer(state.userA2Id, state.schoolAId, []),
        ASSIGNED,
        paperOwnership(assigned),
      ),
    ).toBe(false);
  });

  it("hides another subject's paper from an assigned teacher", async () => {
    const math = await db.paper.findUniqueOrThrow({
      where: { id: state.paperMathId },
      select: paperSelect,
    });
    const assignments = await assignmentsOf(state.membershipA2Id);

    const asA2 = viewer(state.userA2Id, state.schoolAId, assignments);
    expect(asA2.assignments).toEqual([
      { classId: state.classId, subjectId: state.subjectId },
    ]);
    expect(canAccessPaper(asA2, ASSIGNED, paperOwnership(math))).toBe(false);
  });

  it("lets two teachers on the same subject reach each other's papers", async () => {
    const pair = [{ classId: state.classId, subjectId: state.subjectId }];
    const [paperA1, paperA2] = await Promise.all([
      db.paper.findUniqueOrThrow({
        where: { id: state.paperA1Id },
        select: paperSelect,
      }),
      db.paper.findUniqueOrThrow({
        where: { id: state.paperA2Id },
        select: paperSelect,
      }),
    ]);

    expect(
      canAccessPaper(
        viewer(state.userA2Id, state.schoolAId, pair),
        ASSIGNED,
        paperOwnership(paperA1),
      ),
    ).toBe(true);
    expect(
      canAccessPaper(
        viewer(state.userA1Id, state.schoolAId, pair),
        ASSIGNED,
        paperOwnership(paperA2),
      ),
    ).toBe(true);
  });

  it("keeps the paper list inside the tenant for every scope", async () => {
    const institutionId = state.schoolAId;
    const asA1 = viewer(state.userA1Id, institutionId);

    const ownRows = await db.paper.findMany({
      where: { institutionId, ...paperScopeWhere(asA1, OWN) },
      select: { id: true },
    });
    const ownIds = ownRows.map((row) => row.id);
    expect(ownIds.sort()).toEqual(
      [state.paperA1Id, state.paperAssignedId, state.paperMathId].sort(),
    );
    expect(ownIds).not.toContain(state.paperA2Id);

    const allRows = await db.paper.findMany({
      where: { institutionId, ...paperScopeWhere(asA1, ALL) },
      select: { id: true },
    });
    const allIds = allRows.map((row) => row.id);
    expect(allIds).toEqual(
      expect.arrayContaining([
        state.paperA1Id,
        state.paperA2Id,
        state.paperAssignedId,
      ]),
    );
    expect(allIds).not.toContain(state.paperBId);
  });

  it("resolves a platform admin to ALL scope but not past the tenant wall", async () => {
    const platformAdmin: PaperViewer = {
      userId: state.userA1Id,
      institutionId: state.schoolAId,
      isPlatformAdmin: true,
    };
    expect(
      resolvePaperScope(platformAdmin, undefined, PERMISSIONS.paperView),
    ).toBe("ALL");

    const foreign = await db.paper.findUniqueOrThrow({
      where: { id: state.paperBId },
      select: paperSelect,
    });
    expect(canAccessPaper(platformAdmin, ALL, foreign)).toBe(false);
  });

  it("rejects a viewer with no paper permission", () => {
    expect(
      resolvePaperScope(
        viewer(state.userA1Id, state.schoolAId),
        {},
        PERMISSIONS.paperView,
      ),
    ).toBeNull();
  });
});

describe("exam access", () => {
  it("denies another institution's exam regardless of scope", async () => {
    const foreign = await db.exam.findUniqueOrThrow({
      where: { id: state.examBId },
      select: {
        institutionId: true,
        createdById: true,
        slots: { select: { classId: true, subjectId: true } },
      },
    });

    expect(
      canAccessExam(viewer(state.userA1Id, state.schoolAId), ALL, foreign),
    ).toBe(false);
  });

  it("scopes exams to the viewer's ownership or assignment", async () => {
    const institutionId = state.schoolAId;
    const asA2 = viewer(
      state.userA2Id,
      institutionId,
      await assignmentsOf(state.membershipA2Id),
    );

    const ownRows = await db.exam.findMany({
      where: { institutionId, ...examScopeWhere(asA2, OWN) },
      select: { id: true },
    });
    expect(ownRows).toEqual([]);

    const assignedRows = await db.exam.findMany({
      where: { institutionId, ...examScopeWhere(asA2, ASSIGNED) },
      select: { id: true },
    });
    expect(assignedRows.map((row) => row.id)).toEqual([state.examAssignedId]);

    const allRows = await db.exam.findMany({
      where: { institutionId, ...examScopeWhere(asA2, ALL) },
      select: { id: true },
    });
    expect(allRows.map((row) => row.id).sort()).toEqual(
      [state.examAId, state.examAssignedId].sort(),
    );
  });

  it("gives a viewer with no exam permission no rows", () => {
    expect(
      resolveExamScope(
        viewer(state.userA1Id, state.schoolAId),
        {},
        PERMISSIONS.examView,
      ),
    ).toBeNull();
    expect(
      canAccessExam(
        viewer(state.userA1Id, state.schoolAId),
        null,
        { institutionId: state.schoolAId, createdById: state.userA1Id, slots: [] },
      ),
    ).toBe(false);
  });
});

describe("question visibility in the paper builder", () => {
  it("shows published global questions plus the institution's own", async () => {
    const rows = await db.question.findMany({
      where: questionVisibilityWhere(
        viewer(state.userA1Id, state.schoolAId),
        ALL,
        state.schoolAId,
      ),
      select: { id: true },
    });
    const ids = rows.map((row) => row.id);

    expect(ids).toContain(state.questionGlobalPublishedId);
    expect(ids).toContain(state.questionA1Id);
    expect(ids).toContain(state.questionA2Id);
    expect(ids).not.toContain(state.questionBId);
    expect(ids).not.toContain(state.questionGlobalDraftId);
  });

  it("hides a colleague's questions on OWN scope", async () => {
    const rows = await db.question.findMany({
      where: questionVisibilityWhere(
        viewer(state.userA1Id, state.schoolAId),
        OWN,
        state.schoolAId,
      ),
      select: { id: true },
    });
    const ids = rows.map((row) => row.id);

    expect(ids).toContain(state.questionA1Id);
    expect(ids).not.toContain(state.questionA2Id);
    // The published global bank stays readable for everyone.
    expect(ids).toContain(state.questionGlobalPublishedId);
  });
});

describe("library scoping", () => {
  const filters = {
    type: "MCQ" as const,
    classId: "",
    subjectId: "",
    lessonId: "",
    questionTypeKey: "",
    sourceType: "",
    difficulty: "" as const,
    origin: "mine" as const,
    from: "",
    to: "",
    q: "",
    trash: false,
  };

  it("keeps the institution's own bank inside the tenant", async () => {
    const rows = await db.question.findMany({
      where: libraryWhere({
        institutionId: state.schoolAId,
        userId: state.userA1Id,
        questionScope: ALL,
        filters,
      }),
      select: { id: true },
    });
    const ids = rows.map((row) => row.id);

    expect(ids).toEqual(
      expect.arrayContaining([state.questionA1Id, state.questionA2Id]),
    );
    expect(ids).not.toContain(state.questionBId);
  });

  it("narrows to the viewer's own questions on OWN scope", async () => {
    const rows = await db.question.findMany({
      where: libraryWhere({
        institutionId: state.schoolAId,
        userId: state.userA1Id,
        questionScope: OWN,
        filters,
      }),
      select: { id: true },
    });
    const ids = rows.map((row) => row.id);

    expect(ids).toContain(state.questionA1Id);
    expect(ids).not.toContain(state.questionA2Id);
  });

  it("offers only published global questions in the global bank", async () => {
    const rows = await db.question.findMany({
      where: libraryWhere({
        institutionId: state.schoolAId,
        userId: state.userA1Id,
        questionScope: ALL,
        filters: { ...filters, origin: "global" },
      }),
      select: { id: true },
    });
    const ids = rows.map((row) => row.id);

    expect(ids).toContain(state.questionGlobalPublishedId);
    expect(ids).not.toContain(state.questionGlobalDraftId);
  });

  it("lists only the institution's own forks", async () => {
    const rows = await db.question.findMany({
      where: libraryWhere({
        institutionId: state.schoolAId,
        userId: state.userA1Id,
        questionScope: ALL,
        filters: { ...filters, origin: "forked" },
      }),
      select: { id: true },
    });

    expect(rows.map((row) => row.id)).toEqual([state.forkAId]);
  });
});

describe("export records", () => {
  it("cannot resolve another institution's export", async () => {
    const foreign = await db.paperExport.findFirst({
      where: { id: state.exportBId, institutionId: state.schoolAId },
    });
    expect(foreign).toBeNull();

    const own = await db.paperExport.findFirst({
      where: { id: state.exportAId, institutionId: state.schoolAId },
    });
    expect(own?.id).toBe(state.exportAId);
  });

  it("rejects a foreign export through the tenant assertion", async () => {
    const foreign = await db.paperExport.findUniqueOrThrow({
      where: { id: state.exportBId },
      select: { id: true, institutionId: true },
    });

    expect(() =>
      assertTenantOwned(foreign, state.schoolAId),
    ).toThrow(TenantIsolationError);
  });
});
