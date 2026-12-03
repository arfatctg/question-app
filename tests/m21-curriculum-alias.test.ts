import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MODELS } from "@/lib/backup/categories";
import { db } from "@/lib/db";
import { resolveLibraryWhere } from "@/lib/library-queries";
import {
  chapterInClassCurriculum,
  classSubjectPairs,
  curriculumClassIds,
  curriculumOwnerClassId,
  resolveClassSubject,
  resolveClassSubjectForWrite,
  validateCurriculumAlias,
} from "@/lib/taxonomy-alias";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const baseLevel = 50_000 + Math.floor(Math.random() * 10_000);

const state: {
  ownerId: string;
  aliasId: string;
  otherId: string;
  chainId: string;
  subjectId: string;
  linkId: string;
  chapterId: string;
} = {} as never;

async function makeClass(name: string, level: number) {
  return db.class.create({
    data: { name, nameBn: name, level },
    select: { id: true },
  });
}

beforeAll(async () => {
  const [owner, alias, other, chain] = await Promise.all([
    makeClass(`M21 Owner ${suffix}`, baseLevel),
    makeClass(`M21 Alias ${suffix}`, baseLevel + 1),
    makeClass(`M21 Other ${suffix}`, baseLevel + 2),
    makeClass(`M21 Chain ${suffix}`, baseLevel + 3),
  ]);
  state.ownerId = owner.id;
  state.aliasId = alias.id;
  state.otherId = other.id;
  state.chainId = chain.id;

  const subject = await db.subject.create({
    data: {
      name: `M21 Subject ${suffix}`,
      nameBn: `M21 Subject ${suffix}`,
      code: `M21-${suffix}`,
    },
    select: { id: true },
  });
  state.subjectId = subject.id;

  const link = await db.classSubject.create({
    data: { classId: owner.id, subjectId: subject.id },
    select: { id: true },
  });
  state.linkId = link.id;

  const chapter = await db.chapter.create({
    data: { classSubjectId: link.id, title: `M21 Chapter ${suffix}`, order: 1 },
    select: { id: true },
  });
  state.chapterId = chapter.id;
});

afterAll(async () => {
  const ids = [state.ownerId, state.aliasId, state.otherId, state.chainId].filter(Boolean);
  await db.class.updateMany({
    where: { id: { in: ids } },
    data: { curriculumClassId: null },
  });
  await db.classSubject
    .deleteMany({ where: { subjectId: state.subjectId } })
    .catch(() => undefined);
  await db.class.deleteMany({ where: { id: { in: ids } } }).catch(() => undefined);
  await db.subject
    .delete({ where: { id: state.subjectId } })
    .catch(() => undefined);
});

describe("validateCurriculumAlias", () => {
  it("rejects a class pointing at itself", async () => {
    const result = await validateCurriculumAlias(state.ownerId, state.ownerId);
    expect(result).toEqual({
      ok: false,
      error: "A class cannot share its own curriculum.",
    });
  });

  it("accepts an owner and stores its id", async () => {
    const result = await validateCurriculumAlias(state.aliasId, state.ownerId);
    expect(result).toEqual({ ok: true, ownerId: state.ownerId });
  });

  it("rejects an owner that is itself an alias", async () => {
    await db.class.update({
      where: { id: state.aliasId },
      data: { curriculumClassId: state.ownerId },
    });

    const result = await validateCurriculumAlias(state.chainId, state.aliasId);
    expect(result.ok).toBe(false);

    // The chain is ignored, so the middle class keeps no further owner.
    expect(await curriculumOwnerClassId(state.chainId)).toBe(state.chainId);

    await db.class.update({
      where: { id: state.aliasId },
      data: { curriculumClassId: null },
    });
  });

  it("rejects an owner that already has dependants", async () => {
    await db.class.update({
      where: { id: state.aliasId },
      data: { curriculumClassId: state.ownerId },
    });

    const result = await validateCurriculumAlias(state.ownerId, state.otherId);
    expect(result.ok).toBe(false);

    await db.class.update({
      where: { id: state.aliasId },
      data: { curriculumClassId: null },
    });
  });
});

describe("shared curriculum resolution", () => {
  beforeAll(async () => {
    await db.class.update({
      where: { id: state.aliasId },
      data: { curriculumClassId: state.ownerId },
    });
  });

  it("resolves the owner and the whole group", async () => {
    expect(await curriculumOwnerClassId(state.aliasId)).toBe(state.ownerId);
    expect(await curriculumOwnerClassId(state.otherId)).toBe(state.otherId);

    const group = await curriculumClassIds(state.aliasId);
    expect(group).toContain(state.ownerId);
    expect(group).toContain(state.aliasId);
    expect(group).not.toContain(state.otherId);
  });

  it("reads the owner's class-subject link", async () => {
    const link = await resolveClassSubject(state.aliasId, state.subjectId);
    expect(link).toMatchObject({
      id: state.linkId,
      classId: state.ownerId,
      subjectId: state.subjectId,
    });
  });

  it("accepts a write from the alias class and stores the owner link", async () => {
    const result = await resolveClassSubjectForWrite(state.aliasId, state.linkId);
    expect(result).toMatchObject({
      ok: true,
      link: { id: state.linkId, classId: state.ownerId },
    });

    const rejected = await resolveClassSubjectForWrite(state.otherId, state.linkId);
    expect(rejected.ok).toBe(false);
  });

  it("lists alias classes against the owner's subjects", async () => {
    const pairs = await classSubjectPairs();
    expect(pairs).toContainEqual({
      classId: state.ownerId,
      subjectId: state.subjectId,
    });
    expect(pairs).toContainEqual({
      classId: state.aliasId,
      subjectId: state.subjectId,
    });
  });

  it("accepts the owner's chapter for a class that shares its curriculum", async () => {
    expect(
      await chapterInClassCurriculum(state.chapterId, state.ownerId, state.subjectId),
    ).toBe(true);
    expect(
      await chapterInClassCurriculum(state.chapterId, state.aliasId, state.subjectId),
    ).toBe(true);
    expect(
      await chapterInClassCurriculum(state.chapterId, state.otherId, state.subjectId),
    ).toBe(false);
    expect(
      await chapterInClassCurriculum("missing-chapter", state.aliasId, state.subjectId),
    ).toBe(false);
  });

  it("expands a library class filter to the shared group", async () => {
    const where = await resolveLibraryWhere({
      institutionId: "m21-institution",
      userId: "m21-user",
      questionScope: "OWN",
      filters: {
        type: "MCQ",
        classId: state.aliasId,
        subjectId: state.subjectId,
        lessonId: "",
        questionTypeKey: "",
        sourceType: "",
        difficulty: "",
        origin: "mine",
        from: "",
        to: "",
        q: "",
        trash: false,
      },
    });

    expect(where.classId).toEqual({
      in: expect.arrayContaining([state.ownerId, state.aliasId]),
    });
  });
});

describe("backup class spec", () => {
  it("carries the shared-curriculum reference", () => {
    expect(MODELS.class.fields).toContain("curriculumClassId");
  });
});
