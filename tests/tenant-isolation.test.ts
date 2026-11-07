import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import {
  assertTenantOwned,
  TenantIsolationError,
  tenantOrGlobalWhere,
  tenantWhere,
} from "@/lib/tenant-scope";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const state: {
  schoolAId: string;
  schoolBId: string;
  userAId: string;
  userBId: string;
  membershipAId: string;
  membershipBId: string;
  invitationAId: string;
  invitationBId: string;
  globalQuestionId: string;
  questionAId: string;
  questionBId: string;
} = {} as never;

beforeAll(async () => {
  const taxonomy = await db.classSubject.findFirstOrThrow({
    select: { id: true, classId: true, subjectId: true },
  });

  const [schoolA, schoolB] = await Promise.all([
    db.institution.create({
      data: {
        name: `Tenant Test School A ${suffix}`,
        slug: `tenant-test-a-${suffix}`,
        code: `TT-A-${suffix}`,
        type: "SCHOOL",
      },
    }),
    db.institution.create({
      data: {
        name: `Tenant Test School B ${suffix}`,
        slug: `tenant-test-b-${suffix}`,
        code: `TT-B-${suffix}`,
        type: "COACHING_CENTER",
      },
    }),
  ]);

  const [userA, userB] = await Promise.all([
    db.user.create({
      data: { name: "Tenant A Teacher", email: `tenant-a-${suffix}@test.local` },
    }),
    db.user.create({
      data: { name: "Tenant B Teacher", email: `tenant-b-${suffix}@test.local` },
    }),
  ]);

  const [membershipA, membershipB] = await Promise.all([
    db.membership.create({
      data: { userId: userA.id, institutionId: schoolA.id, title: "Original A" },
    }),
    db.membership.create({
      data: { userId: userB.id, institutionId: schoolB.id, title: "Original B" },
    }),
  ]);

  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const [invitationA, invitationB] = await Promise.all([
    db.invitation.create({
      data: {
        institutionId: schoolA.id,
        email: `invite-a-${suffix}@test.local`,
        token: `token-a-${suffix}`,
        expiresAt,
      },
    }),
    db.invitation.create({
      data: {
        institutionId: schoolB.id,
        email: `invite-b-${suffix}@test.local`,
        token: `token-b-${suffix}`,
        expiresAt,
      },
    }),
  ]);

  const questionBase = {
    classId: taxonomy.classId,
    subjectId: taxonomy.subjectId,
    classSubjectId: taxonomy.id,
    type: "MCQ" as const,
    payload: { stem: "Tenant isolation fixture" },
  };

  const [globalQuestion, questionA, questionB] = await Promise.all([
    db.question.create({ data: { ...questionBase, institutionId: null } }),
    db.question.create({ data: { ...questionBase, institutionId: schoolA.id } }),
    db.question.create({ data: { ...questionBase, institutionId: schoolB.id } }),
  ]);

  Object.assign(state, {
    schoolAId: schoolA.id,
    schoolBId: schoolB.id,
    userAId: userA.id,
    userBId: userB.id,
    membershipAId: membershipA.id,
    membershipBId: membershipB.id,
    invitationAId: invitationA.id,
    invitationBId: invitationB.id,
    globalQuestionId: globalQuestion.id,
    questionAId: questionA.id,
    questionBId: questionB.id,
  });
});

afterAll(async () => {
  const institutionIds = [state.schoolAId, state.schoolBId].filter(Boolean);
  const userIds = [state.userAId, state.userBId].filter(Boolean);
  const questionIds = [
    state.globalQuestionId,
    state.questionAId,
    state.questionBId,
  ].filter(Boolean);

  if (institutionIds.length) {
    await db.invitation.deleteMany({
      where: { institutionId: { in: institutionIds } },
    });
    await db.membership.deleteMany({
      where: { institutionId: { in: institutionIds } },
    });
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

describe("tenant isolation: memberships", () => {
  it("lists only the active institution's members", async () => {
    const members = await db.membership.findMany({
      where: tenantWhere(state.schoolAId),
      select: { id: true, institutionId: true },
    });

    expect(members.map((member) => member.id)).toContain(state.membershipAId);
    expect(members.map((member) => member.id)).not.toContain(
      state.membershipBId,
    );
    expect(
      members.every((member) => member.institutionId === state.schoolAId),
    ).toBe(true);
  });

  it("cannot load another institution's membership by id", async () => {
    const crossTenant = await db.membership.findFirst({
      where: { id: state.membershipBId, ...tenantWhere(state.schoolAId) },
    });

    expect(crossTenant).toBeNull();
  });

  it("cannot update another institution's membership by id", async () => {
    const result = await db.membership.updateMany({
      where: { id: state.membershipBId, ...tenantWhere(state.schoolAId) },
      data: { title: "hijacked" },
    });

    const untouched = await db.membership.findUniqueOrThrow({
      where: { id: state.membershipBId },
      select: { title: true },
    });

    expect(result.count).toBe(0);
    expect(untouched.title).toBe("Original B");
  });
});

describe("tenant isolation: invitations", () => {
  it("cannot revoke another institution's invitation", async () => {
    const result = await db.invitation.updateMany({
      where: { id: state.invitationBId, ...tenantWhere(state.schoolAId) },
      data: { acceptedAt: new Date() },
    });

    const untouched = await db.invitation.findUniqueOrThrow({
      where: { id: state.invitationBId },
      select: { acceptedAt: true },
    });

    expect(result.count).toBe(0);
    expect(untouched.acceptedAt).toBeNull();
  });

  it("finds invitations only within the active institution", async () => {
    const invitations = await db.invitation.findMany({
      where: { ...tenantWhere(state.schoolAId), acceptedAt: null },
      select: { id: true },
    });

    expect(invitations.map((invitation) => invitation.id)).toEqual([
      state.invitationAId,
    ]);
  });
});

describe("tenant isolation: global vs institution questions", () => {
  it("tenant-scoped queries see only the institution's own questions", async () => {
    const questions = await db.question.findMany({
      where: tenantWhere(state.schoolAId),
      select: { id: true },
    });

    const ids = questions.map((question) => question.id);
    expect(ids).toContain(state.questionAId);
    expect(ids).not.toContain(state.questionBId);
    expect(ids).not.toContain(state.globalQuestionId);
  });

  it("library queries include global questions plus the institution's own", async () => {
    const questions = await db.question.findMany({
      where: tenantOrGlobalWhere(state.schoolAId),
      select: { id: true },
    });

    const ids = questions.map((question) => question.id);
    expect(ids).toContain(state.globalQuestionId);
    expect(ids).toContain(state.questionAId);
    expect(ids).not.toContain(state.questionBId);
  });

  it("assertTenantOwned rejects another institution's question", async () => {
    const foreignQuestion = await db.question.findUniqueOrThrow({
      where: { id: state.questionBId },
      select: { id: true, institutionId: true },
    });

    expect(() => assertTenantOwned(foreignQuestion, state.schoolAId)).toThrow(
      TenantIsolationError,
    );

    const ownQuestion = await db.question.findUniqueOrThrow({
      where: { id: state.questionAId },
      select: { id: true, institutionId: true },
    });
    expect(assertTenantOwned(ownQuestion, state.schoolAId)).toBe(ownQuestion);
  });
});
