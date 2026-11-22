import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { normalizeExtractionEdit } from "@/lib/ai/extract";
import { generationDenial } from "@/lib/ai/generation-grant";
import { db } from "@/lib/db";
import { parseGenerationRequest } from "@/lib/generation-request";
import {
  allocateChars,
  loadChapterText,
} from "@/lib/generation-sources";
import { consumeQuota, QUOTA, quotaLimit } from "@/lib/quota";
import { stripHtml } from "@/lib/questions";
import type { TenantContext } from "@/lib/tenant";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const SMALL_TEXT = "ছোট অধ্যায় পাঠ ".repeat(10).trim();
const BIG_TEXT = "পাঠ্য ".repeat(2000).trim();

const state: {
  institutionAId: string;
  institutionBId: string;
  classId: string;
  subjectId: string;
  classSubjectId: string;
  bookId: string;
  smallChapterId: string;
  bigChapterId: string;
  teacherUserId: string;
  teacherMembershipId: string;
  adminUserId: string;
  adminMembershipId: string;
  teacherRoleId: string;
  schoolAdminRoleId: string;
  adminAMembershipId: string;
} = {} as never;

function tenantFor(
  membershipId: string | null,
  options: { institutionId: string; isPlatformAdmin?: boolean },
): TenantContext {
  return {
    user: {
      id: "m19-user",
      name: "M19 User",
      email: `m19-${suffix}@example.com`,
      isPlatformAdmin: options.isPlatformAdmin ?? false,
    },
    memberships: [],
    membership: membershipId
      ? {
          id: membershipId,
          institutionId: options.institutionId,
          institutionName: "M19",
          institutionSlug: `m19-${suffix}`,
          roleKey: null,
          roleName: null,
          permissions: {},
        }
      : null,
    institution: {
      id: options.institutionId,
      name: "M19 Institution",
      slug: `m19-${suffix}`,
      code: `M19-${suffix}`,
      brandColor: "#276500",
      logoUrl: null,
    },
    isSupport: false,
    teachingAssignments: [],
  };
}

beforeAll(async () => {
  const teacherRole = await db.role.findFirstOrThrow({
    where: { key: "teacher", institutionId: null },
    select: { id: true },
  });
  const schoolAdminRole = await db.role.findFirstOrThrow({
    where: { key: "school_admin", institutionId: null },
    select: { id: true },
  });
  state.teacherRoleId = teacherRole.id;
  state.schoolAdminRoleId = schoolAdminRole.id;

  const [institutionA, institutionB] = await Promise.all([
    db.institution.create({
      data: {
        name: `M19 Generation A ${suffix}`,
        slug: `m19-generation-a-${suffix}`,
        code: `M19-A-${suffix}`,
        type: "SCHOOL",
      },
      select: { id: true },
    }),
    db.institution.create({
      data: {
        name: `M19 Generation B ${suffix}`,
        slug: `m19-generation-b-${suffix}`,
        code: `M19-B-${suffix}`,
        type: "SCHOOL",
      },
      select: { id: true },
    }),
  ]);
  state.institutionAId = institutionA.id;
  state.institutionBId = institutionB.id;

  const klass = await db.class.create({
    data: {
      name: `M19 Class ${suffix}`,
      nameBn: "উনিশ",
      level: 5000 + Math.floor(Math.random() * 40_000),
    },
    select: { id: true },
  });
  state.classId = klass.id;

  const subject = await db.subject.create({
    data: {
      name: `M19 Subject ${suffix}`,
      nameBn: "বিষয়",
      code: `m19-${suffix}`,
    },
    select: { id: true },
  });
  state.subjectId = subject.id;

  const link = await db.classSubject.create({
    data: { classId: klass.id, subjectId: subject.id },
    select: { id: true },
  });
  state.classSubjectId = link.id;

  const book = await db.book.create({
    data: {
      classSubjectId: link.id,
      title: `M19 Book ${suffix}`,
      version: "M19 version",
      status: "PUBLISHED",
      order: 1,
      publishedAt: new Date(),
    },
    select: { id: true },
  });
  state.bookId = book.id;

  const [smallChapter, bigChapter] = await Promise.all([
    db.bookChapter.create({
      data: { bookId: book.id, title: "Small chapter", order: 1 },
      select: { id: true },
    }),
    db.bookChapter.create({
      data: { bookId: book.id, title: "Big chapter", order: 2 },
      select: { id: true },
    }),
  ]);
  state.smallChapterId = smallChapter.id;
  state.bigChapterId = bigChapter.id;

  await Promise.all([
    db.bookPage.create({
      data: {
        bookChapterId: smallChapter.id,
        order: 1,
        plainText: SMALL_TEXT,
        html: `<p>${SMALL_TEXT}</p>`,
      },
    }),
    db.bookPage.create({
      data: {
        bookChapterId: bigChapter.id,
        order: 1,
        plainText: BIG_TEXT,
        html: `<p>${BIG_TEXT}</p>`,
      },
    }),
  ]);

  const [teacher, admin] = await Promise.all([
    db.user.create({
      data: { name: "M19 Teacher", email: `m19-teacher-${suffix}@example.com` },
      select: { id: true },
    }),
    db.user.create({
      data: { name: "M19 Admin", email: `m19-admin-${suffix}@example.com` },
      select: { id: true },
    }),
  ]);
  state.teacherUserId = teacher.id;
  state.adminUserId = admin.id;

  const [teacherMembership, adminMembership, adminAMembership] = await Promise.all([
    db.membership.create({
      data: {
        userId: teacher.id,
        institutionId: institutionB.id,
        roleId: teacherRole.id,
      },
      select: { id: true },
    }),
    db.membership.create({
      data: {
        userId: admin.id,
        institutionId: institutionB.id,
        roleId: schoolAdminRole.id,
      },
      select: { id: true },
    }),
    db.membership.create({
      data: {
        userId: admin.id,
        institutionId: institutionA.id,
        roleId: schoolAdminRole.id,
      },
      select: { id: true },
    }),
  ]);
  state.teacherMembershipId = teacherMembership.id;
  state.adminMembershipId = adminMembership.id;
  state.adminAMembershipId = adminAMembership.id;

  await db.aiGenerationGrant.create({
    data: {
      institutionId: institutionA.id,
      curriculumQuestionsLimit: 300,
      booksQuestionsLimit: 300,
      runsLimit: 20,
      roles: { create: [{ roleId: schoolAdminRole.id }] },
    },
  });
});

afterAll(async () => {
  const institutionIds = [state.institutionAId, state.institutionBId].filter(Boolean);

  if (institutionIds.length) {
    await db.usageCounter.deleteMany({
      where: { institutionId: { in: institutionIds } },
    });
    await db.aiGenerationGrant.deleteMany({
      where: { institutionId: { in: institutionIds } },
    });
    await db.institution.deleteMany({ where: { id: { in: institutionIds } } });
  }
  if (state.teacherUserId) {
    await db.user.deleteMany({
      where: { id: { in: [state.teacherUserId, state.adminUserId].filter(Boolean) } },
    });
  }
  if (state.classId) {
    await db.class.deleteMany({ where: { id: state.classId } });
  }
  if (state.subjectId) {
    await db.subject.deleteMany({ where: { id: state.subjectId } });
  }

  await db.$disconnect();
});

describe("seeded permission", () => {
  it("gives question.generate to platform_admin but not school_admin", async () => {
    const permission = await db.permission.findFirstOrThrow({
      where: { key: "question.generate" },
      select: { id: true },
    });
    const [platform, school] = await Promise.all([
      db.role.findFirstOrThrow({
        where: { key: "platform_admin", institutionId: null },
        select: { id: true },
      }),
      db.role.findFirstOrThrow({
        where: { key: "school_admin", institutionId: null },
        select: { id: true },
      }),
    ]);

    const [platformGrant, schoolGrant] = await Promise.all([
      db.rolePermission.findUnique({
        where: {
          roleId_permissionId: {
            roleId: platform.id,
            permissionId: permission.id,
          },
        },
      }),
      db.rolePermission.findUnique({
        where: {
          roleId_permissionId: {
            roleId: school.id,
            permissionId: permission.id,
          },
        },
      }),
    ]);

    expect(platformGrant).not.toBeNull();
    expect(schoolGrant).toBeNull();
  });
});

describe("allocateChars / loadChapterText", () => {
  it("splits the budget and re-pools what a short chapter does not use", () => {
    expect(allocateChars([100, 100], 400)).toEqual([100, 100]);
    const [small, big] = allocateChars([100, 1000], 400);
    expect(small).toBe(100);
    expect(big).toBe(300);
    expect(allocateChars([], 100)).toEqual([]);
  });

  it("keeps every chapter alive and trims the largest at a word", async () => {
    const loaded = await loadChapterText(
      [state.smallChapterId, state.bigChapterId],
      4000,
    );

    expect(loaded.chapters).toHaveLength(2);
    expect(loaded.truncated).toBe(true);
    expect(loaded.characters).toBeLessThanOrEqual(4000);
    expect(loaded.characters).toBeGreaterThan(3000);

    const small = loaded.chapters.find((chapter) => chapter.title === "Small chapter");
    const big = loaded.chapters.find((chapter) => chapter.title === "Big chapter");
    expect(small?.text).toBe(SMALL_TEXT);
    expect(big?.text.length).toBeLessThan(BIG_TEXT.length);
    expect(big?.text.endsWith(" ")).toBe(false);
  });

  it("sends whole chapters when they fit under the default budget", async () => {
    const loaded = await loadChapterText([
      state.smallChapterId,
      state.bigChapterId,
    ]);

    expect(loaded.truncated).toBe(false);
    expect(loaded.characters).toBe(SMALL_TEXT.length + BIG_TEXT.length);
  });
});

describe("parseGenerationRequest", () => {
  const available = ["chapter-a", "chapter-b"];

  it("accepts a normal request and dedupes the chapters", () => {
    const result = parseGenerationRequest({
      chapterIds: [" chapter-a ", "chapter-a", "chapter-b"],
      availableChapterIds: available,
      type: "mcq",
      amount: "10",
    });

    expect(result).toEqual({
      ok: true,
      data: {
        chapterIds: ["chapter-a", "chapter-b"],
        type: "MCQ",
        amount: 10,
      },
    });
  });

  it("rejects a request with no chapters", () => {
    const result = parseGenerationRequest({
      chapterIds: [],
      availableChapterIds: available,
      type: "CQ",
      amount: 5,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects a chapter from another subject", () => {
    const result = parseGenerationRequest({
      chapterIds: ["chapter-c"],
      availableChapterIds: available,
      type: "CQ",
      amount: 5,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not in this subject/);
  });

  it("rejects an unknown type and out-of-range amounts", () => {
    for (const amount of [0, 31, "abc", 1.5]) {
      const result = parseGenerationRequest({
        chapterIds: ["chapter-a"],
        availableChapterIds: available,
        type: "Essay",
        amount,
      });
      expect(result.ok).toBe(false);
    }

    const badType = parseGenerationRequest({
      chapterIds: ["chapter-a"],
      availableChapterIds: available,
      type: "Essay",
      amount: 5,
    });
    expect(badType.ok).toBe(false);
    if (!badType.ok) expect(badType.error).toBe("Choose CQ or MCQ.");

    const tooMany = parseGenerationRequest({
      chapterIds: ["chapter-a"],
      availableChapterIds: available,
      type: "CQ",
      amount: 31,
    });
    expect(tooMany.ok).toBe(false);
  });
});

describe("generation quota", () => {
  it("leaves an institution without a grant uncapped", async () => {
    expect(
      await quotaLimit(state.institutionBId, QUOTA.generationCurriculum),
    ).toBeNull();
    expect(
      await quotaLimit(state.institutionBId, QUOTA.generationRun),
    ).toBeNull();
  });

  it("uses the grant's limits without a subscription", async () => {
    expect(
      await quotaLimit(state.institutionAId, QUOTA.generationCurriculum),
    ).toBe(300);
    expect(await quotaLimit(state.institutionAId, QUOTA.generationRun)).toBe(20);
  });

  it("counts runs and questions on the grant", async () => {
    const run = await consumeQuota(state.institutionAId, QUOTA.generationRun);
    expect(run).toMatchObject({ ok: true, used: 1, limit: 20 });

    const questions = await consumeQuota(
      state.institutionAId,
      QUOTA.generationCurriculum,
      31,
    );
    expect(questions).toMatchObject({ ok: true, used: 31, limit: 300 });

    const tooMany = await consumeQuota(
      state.institutionAId,
      QUOTA.generationCurriculum,
      270,
    );
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.error).toMatch(/limit reached/);
  });

  it("closes one source without pausing the grant", async () => {
    await db.aiGenerationGrant.update({
      where: { institutionId: state.institutionAId },
      data: { curriculumEnabled: false },
    });

    expect(
      await quotaLimit(state.institutionAId, QUOTA.generationCurriculum),
    ).toBe(0);
    expect(await quotaLimit(state.institutionAId, QUOTA.generationRun)).toBe(20);
    expect(
      await generationDenial(
        tenantFor(state.adminAMembershipId, {
          institutionId: state.institutionAId,
        }),
        "curriculum",
      ),
    ).toMatch(/Curriculum generation is turned off/);

    await db.aiGenerationGrant.update({
      where: { institutionId: state.institutionAId },
      data: { curriculumEnabled: true },
    });
  });

  it("still meters plan keys against the subscription", async () => {
    expect(await quotaLimit(state.institutionAId, QUOTA.extraction)).toBe(0);
  });

  it("blocks everything while the grant is paused", async () => {
    await db.aiGenerationGrant.update({
      where: { institutionId: state.institutionAId },
      data: { enabled: false },
    });

    expect(
      await quotaLimit(state.institutionAId, QUOTA.generationCurriculum),
    ).toBe(0);
    const result = await consumeQuota(
      state.institutionAId,
      QUOTA.generationRun,
    );
    expect(result.ok).toBe(false);

    await db.aiGenerationGrant.update({
      where: { institutionId: state.institutionAId },
      data: { enabled: true },
    });
  });
});

describe("generationDenial", () => {
  it("denies an institution with no grant", async () => {
    const denial = await generationDenial(
      tenantFor(state.teacherMembershipId, {
        institutionId: state.institutionBId,
      }),
    );
    expect(denial).toMatch(/has not been enabled/);
  });

  it("allows only the roles the grant lists", async () => {
    await db.aiGenerationGrant.create({
      data: {
        institutionId: state.institutionBId,
        curriculumQuestionsLimit: 50,
        booksQuestionsLimit: 50,
        runsLimit: 5,
        roles: { create: [{ roleId: state.schoolAdminRoleId }] },
      },
    });

    const teacher = await generationDenial(
      tenantFor(state.teacherMembershipId, {
        institutionId: state.institutionBId,
      }),
    );
    expect(teacher).toMatch(/role cannot generate/);

    const admin = await generationDenial(
      tenantFor(state.adminMembershipId, {
        institutionId: state.institutionBId,
      }),
    );
    expect(admin).toBeNull();
  });

  it("lets a platform admin generate in support mode", async () => {
    const denial = await generationDenial(
      tenantFor(null, {
        institutionId: state.institutionBId,
        isPlatformAdmin: true,
      }),
    );
    expect(denial).toBeNull();
  });

  it("denies everyone while paused", async () => {
    await db.aiGenerationGrant.update({
      where: { institutionId: state.institutionBId },
      data: { enabled: false },
    });

    const denial = await generationDenial(
      tenantFor(state.adminMembershipId, {
        institutionId: state.institutionBId,
      }),
    );
    expect(denial).toMatch(/paused/);
  });
});

describe("normalizeExtractionEdit for MCQ drafts", () => {
  it("keeps four sanitised options and the marked key", () => {
    const result = normalizeExtractionEdit({
      stem: "<p>Which one?</p>",
      parts: [],
      marks: 1,
      options: ["<p>One</p>", "<p>Two</p>", "<p>Three</p>", "<p>Four</p>"],
      correctIndex: 2,
    });

    expect(result.options?.map((option) => stripHtml(option))).toEqual([
      "One",
      "Two",
      "Three",
      "Four",
    ]);
    expect(result.correctIndex).toBe(2);
  });

  it("pads missing options and drops an out-of-range key", () => {
    const result = normalizeExtractionEdit({
      stem: "Stem",
      parts: [],
      marks: 1,
      options: ["A", "B"],
      correctIndex: 7,
    });

    expect(result.options).toHaveLength(4);
    expect(result.options?.slice(2)).toEqual(["", ""]);
    expect(result.correctIndex).toBe(-1);
  });

  it("leaves extraction edits without options untouched", () => {
    const result = normalizeExtractionEdit({
      stem: "Stem",
      parts: [],
      marks: 1,
    });

    expect(result.options).toBeUndefined();
    expect(result.correctIndex).toBeUndefined();
  });
});
