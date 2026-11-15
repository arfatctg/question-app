import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import {
  canAccessExam,
  examScopeWhere,
  resolveExamScope,
  type ExamViewer,
} from "@/lib/exam-access";
import {
  deriveExamStatus,
  SLOT_DEFAULTS,
  slotProgress,
  slotTargets,
} from "@/lib/exam-status";
import { PERMISSIONS } from "@/lib/permissions";
import { tenantWhere } from "@/lib/tenant-scope";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-03-10T12:00:00.000Z");

const baseExam = {
  status: "SCHEDULED" as const,
  statusOverride: false,
  startDate: null,
  endDate: null,
};

describe("deriveExamStatus", () => {
  it("keeps archived exams archived even with an override", () => {
    expect(
      deriveExamStatus(
        { ...baseExam, status: "ARCHIVED", statusOverride: true },
        now,
      ),
    ).toBe("ARCHIVED");
  });

  it("honours an explicit status override over the dates", () => {
    expect(
      deriveExamStatus(
        {
          ...baseExam,
          status: "COMPLETED",
          statusOverride: true,
          startDate: new Date(now.getTime() + 5 * DAY),
          endDate: new Date(now.getTime() + 6 * DAY),
        },
        now,
      ),
    ).toBe("COMPLETED");
  });

  it("falls back to the stored status when no dates are set", () => {
    expect(deriveExamStatus({ ...baseExam, status: "RUNNING" }, now)).toBe(
      "RUNNING",
    );
  });

  it("is scheduled before the start date", () => {
    expect(
      deriveExamStatus(
        {
          ...baseExam,
          startDate: new Date(now.getTime() + DAY),
          endDate: new Date(now.getTime() + 2 * DAY),
        },
        now,
      ),
    ).toBe("SCHEDULED");
  });

  it("is running between the start and end dates", () => {
    expect(
      deriveExamStatus(
        {
          ...baseExam,
          startDate: new Date(now.getTime() - DAY),
          endDate: new Date(now.getTime() + DAY),
        },
        now,
      ),
    ).toBe("RUNNING");
  });

  it("treats the end date as the whole final day", () => {
    const endDate = new Date("2026-03-10T00:00:00.000Z");
    expect(deriveExamStatus({ ...baseExam, endDate }, new Date("2026-03-10T23:59:00.000Z"))).toBe(
      "RUNNING",
    );
    expect(deriveExamStatus({ ...baseExam, endDate }, new Date("2026-03-11T00:00:00.000Z"))).toBe(
      "COMPLETED",
    );
  });

  it("is completed after the end date has passed", () => {
    expect(
      deriveExamStatus(
        { ...baseExam, endDate: new Date(now.getTime() - 2 * DAY) },
        now,
      ),
    ).toBe("COMPLETED");
  });
});

describe("slot blueprints", () => {
  it("uses paper-type defaults when targets are unset", () => {
    expect(slotTargets({ paperType: "MCQ", targetCount: null, targetMarks: null })).toEqual(
      { count: SLOT_DEFAULTS.MCQ.targetCount, marks: SLOT_DEFAULTS.MCQ.targetMarks },
    );
    expect(slotTargets({ paperType: "CQ", targetCount: null, targetMarks: null })).toEqual(
      { count: SLOT_DEFAULTS.CQ.targetCount, marks: SLOT_DEFAULTS.CQ.targetMarks },
    );
  });

  it("prefers the saved targets", () => {
    expect(
      slotTargets({ paperType: "MCQ", targetCount: 30, targetMarks: 60 }),
    ).toEqual({ count: 30, marks: 60 });
  });
});

describe("slotProgress", () => {
  it("is incomplete and empty when the target is zero", () => {
    expect(slotProgress(4, 0)).toEqual({
      selected: 4,
      target: 0,
      complete: false,
      percent: 0,
    });
  });

  it("completes once the selection reaches the target", () => {
    expect(slotProgress(25, 25)).toMatchObject({
      complete: true,
      percent: 100,
    });
  });

  it("caps the bar at 100 percent and ignores negative input", () => {
    expect(slotProgress(40, 25)).toMatchObject({ complete: true, percent: 100 });
    expect(slotProgress(-1, 10)).toMatchObject({ selected: 0, percent: 0 });
  });
});

describe("exam permissions", () => {
  const pair = { classId: "class-bn", subjectId: "subject-bn" };
  const viewer: ExamViewer = {
    userId: "user-1",
    institutionId: "inst-a",
    isPlatformAdmin: false,
    assignments: [pair],
  };

  const ownExam = {
    institutionId: "inst-a",
    createdById: "user-1",
    slots: [],
  };
  const assignedExam = {
    institutionId: "inst-a",
    createdById: "user-2",
    slots: [pair],
  };
  const foreignExam = {
    institutionId: "inst-b",
    createdById: "user-1",
    slots: [pair],
  };

  it("gives platform admins full scope", () => {
    expect(
      resolveExamScope({ ...viewer, isPlatformAdmin: true }, undefined, PERMISSIONS.examView),
    ).toBe("ALL");
  });

  it("reads the membership scope for the permission key", () => {
    expect(
      resolveExamScope(viewer, { [PERMISSIONS.examView]: "ASSIGNED" }, PERMISSIONS.examView),
    ).toBe("ASSIGNED");
    expect(resolveExamScope(viewer, {}, PERMISSIONS.examView)).toBeNull();
  });

  it("never allows an exam from another institution", () => {
    expect(canAccessExam(viewer, "ALL", foreignExam)).toBe(false);
    expect(canAccessExam(viewer, "OWN", foreignExam)).toBe(false);
  });

  it("scopes OWN to the creator and ASSIGNED to the taught subject", () => {
    expect(canAccessExam(viewer, "ALL", ownExam)).toBe(true);
    expect(canAccessExam(viewer, "OWN", ownExam)).toBe(true);
    expect(canAccessExam(viewer, "OWN", assignedExam)).toBe(false);
    expect(canAccessExam(viewer, "ASSIGNED", assignedExam)).toBe(true);
    expect(
      canAccessExam(
        viewer,
        "ASSIGNED",
        { ...assignedExam, slots: [{ classId: "class-math", subjectId: "subject-math" }] },
      ),
    ).toBe(false);
    expect(canAccessExam({ ...viewer, assignments: [] }, "ASSIGNED", assignedExam)).toBe(
      false,
    );
    expect(canAccessExam(viewer, null, ownExam)).toBe(false);
  });

  it("builds the list filter for each scope", () => {
    expect(examScopeWhere(viewer, "ALL")).toEqual({});
    expect(examScopeWhere(viewer, null)).toEqual({});
    expect(examScopeWhere(viewer, "OWN")).toEqual({ createdById: "user-1" });
    expect(examScopeWhere(viewer, "ASSIGNED")).toEqual({
      OR: [
        { createdById: "user-1" },
        { slots: { some: { classId: "class-bn", subjectId: "subject-bn" } } },
      ],
    });
  });
});

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const state: {
  schoolAId: string;
  schoolBId: string;
  examAId: string;
  examBId: string;
} = {} as never;

beforeAll(async () => {
  const [schoolA, schoolB] = await Promise.all([
    db.institution.create({
      data: {
        name: `Exam Tenant A ${suffix}`,
        slug: `exam-tenant-a-${suffix}`,
        code: `ET-A-${suffix}`,
        type: "SCHOOL",
      },
    }),
    db.institution.create({
      data: {
        name: `Exam Tenant B ${suffix}`,
        slug: `exam-tenant-b-${suffix}`,
        code: `ET-B-${suffix}`,
        type: "SCHOOL",
      },
    }),
  ]);

  const [examA, examB] = await Promise.all([
    db.exam.create({
      data: {
        institutionId: schoolA.id,
        name: `Isolation Exam A ${suffix}`,
        status: "SCHEDULED",
      },
    }),
    db.exam.create({
      data: {
        institutionId: schoolB.id,
        name: `Isolation Exam B ${suffix}`,
        status: "SCHEDULED",
      },
    }),
  ]);

  Object.assign(state, {
    schoolAId: schoolA.id,
    schoolBId: schoolB.id,
    examAId: examA.id,
    examBId: examB.id,
  });
});

afterAll(async () => {
  const institutionIds = [state.schoolAId, state.schoolBId].filter(Boolean);
  if (institutionIds.length) {
    await db.exam.deleteMany({ where: { institutionId: { in: institutionIds } } });
    await db.institution.deleteMany({ where: { id: { in: institutionIds } } });
  }
  await db.$disconnect();
});

describe("tenant isolation: exams", () => {
  it("lists only the active institution's exams", async () => {
    const exams = await db.exam.findMany({
      where: { ...tenantWhere(state.schoolAId), deletedAt: null },
      select: { id: true },
    });

    const ids = exams.map((exam) => exam.id);
    expect(ids).toContain(state.examAId);
    expect(ids).not.toContain(state.examBId);
  });

  it("cannot load another institution's exam by id", async () => {
    const crossTenant = await db.exam.findFirst({
      where: { id: state.examBId, ...tenantWhere(state.schoolAId) },
    });

    expect(crossTenant).toBeNull();
  });

  it("cannot update another institution's exam", async () => {
    const result = await db.exam.updateMany({
      where: { id: state.examBId, ...tenantWhere(state.schoolAId) },
      data: { name: "hijacked" },
    });

    const untouched = await db.exam.findUniqueOrThrow({
      where: { id: state.examBId },
      select: { name: true },
    });

    expect(result.count).toBe(0);
    expect(untouched.name).toContain("Isolation Exam B");
  });

  it("cannot delete another institution's exam", async () => {
    const result = await db.exam.updateMany({
      where: { id: state.examBId, ...tenantWhere(state.schoolAId) },
      data: { deletedAt: new Date() },
    });

    const untouched = await db.exam.findUniqueOrThrow({
      where: { id: state.examBId },
      select: { deletedAt: true },
    });

    expect(result.count).toBe(0);
    expect(untouched.deletedAt).toBeNull();
  });
});
