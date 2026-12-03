import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { SHAPE_STORAGE_TYPE } from "@/lib/group-kinds";
import {
  payloadExcerpt,
  validateQuestionDraft,
  type CqPayload,
  type McqPayload,
  type QuestionDraft,
} from "@/lib/questions";
import {
  defaultQuestionTypeForShape,
  questionTypeForClassSubject,
  sectionTypesForClassSubject,
} from "@/lib/section-types";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const state: {
  ownerId: string;
  aliasId: string;
  otherId: string;
  subjectId: string;
  typeId: string;
  typeKey: string;
} = {} as never;

function baseDraft(overrides: Partial<QuestionDraft>): QuestionDraft {
  return {
    type: "CQ",
    language: "BN",
    stem: "",
    options: [],
    correctIndex: -1,
    explanation: "",
    parts: [],
    marks: null,
    source: "",
    ...overrides,
  };
}

beforeAll(async () => {
  const level = 70_000 + Math.floor(Math.random() * 10_000);
  const [owner, alias, other] = await Promise.all([
    db.class.create({ data: { name: `M27 Owner ${suffix}`, nameBn: "M27", level } }),
    db.class.create({
      data: { name: `M27 Alias ${suffix}`, nameBn: "M27", level: level + 1 },
    }),
    db.class.create({
      data: { name: `M27 Other ${suffix}`, nameBn: "M27", level: level + 2 },
    }),
  ]);
  state.ownerId = owner.id;
  state.aliasId = alias.id;
  state.otherId = other.id;
  await db.class.update({
    where: { id: alias.id },
    data: { curriculumClassId: owner.id },
  });

  const subject = await db.subject.create({
    data: { name: `M27 Subject ${suffix}`, nameBn: "M27", code: `M27-${suffix}` },
  });
  state.subjectId = subject.id;
  await db.classSubject.create({
    data: { classId: owner.id, subjectId: subject.id },
  });

  state.typeKey = `m27-parts-${suffix}`;
  const type = await db.primarySectionType.create({
    data: {
      key: state.typeKey,
      label: "M27 Creative",
      labelBn: "M27 সৃজনশীল",
      instruction: "M27 Creative",
      instructionBn: "M27 সৃজনশীল",
      shape: "PARTS",
      perItemMarks: 1,
      order: 500,
    },
  });
  state.typeId = type.id;
  // Targets live on the curriculum owner, never on the alias class.
  await db.primarySectionTypeTarget.create({
    data: {
      sectionTypeId: type.id,
      classId: owner.id,
      subjectId: subject.id,
    },
  });
});

afterAll(async () => {
  await db.primarySectionTypeTarget
    .deleteMany({ where: { sectionTypeId: state.typeId } })
    .catch(() => undefined);
  await db.primarySectionType
    .delete({ where: { id: state.typeId } })
    .catch(() => undefined);
  await db.classSubject
    .deleteMany({ where: { subjectId: state.subjectId } })
    .catch(() => undefined);
  const ids = [state.ownerId, state.aliasId, state.otherId].filter(Boolean);
  await db.class
    .updateMany({ where: { id: { in: ids } }, data: { curriculumClassId: null } })
    .catch(() => undefined);
  await db.class.deleteMany({ where: { id: { in: ids } } }).catch(() => undefined);
  await db.subject.delete({ where: { id: state.subjectId } }).catch(() => undefined);
});

describe("payloadExcerpt", () => {
  it("returns an MCQ stem", () => {
    const payload: McqPayload = {
      stem: "What is 2 + 2?",
      options: ["2", "3", "4", "5"],
      correctIndex: 2,
    };
    expect(payloadExcerpt(payload)).toBe("What is 2 + 2?");
  });

  it("falls back to the first part of a written question with no stem", () => {
    const payload: CqPayload = {
      stem: "",
      parts: [{ key: "a", text: "Write a letter to your friend.", marks: 10 }],
    };
    expect(payloadExcerpt(payload)).toBe("Write a letter to your friend.");
  });

  it("prefers a non-empty stem over the parts", () => {
    const payload: CqPayload = {
      stem: "Read the passage and answer.",
      parts: [{ key: "a", text: "Who is the speaker?", marks: 1 }],
    };
    expect(payloadExcerpt(payload)).toBe("Read the passage and answer.");
  });
});

describe("validateQuestionDraft", () => {
  it("accepts a CQ with an empty stem and one answered part", () => {
    const result = validateQuestionDraft(
      baseDraft({
        parts: [
          {
            key: "a",
            text: "Write a letter to your friend.",
            marks: 10,
            answer: "",
            kind: "text",
            options: [],
            correctIndex: -1,
          },
        ],
      }),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.payload).toMatchObject({ stem: "", parts: [{ key: "a" }] });
      expect(result.marks).toBe(10);
    }
  });

  it("still rejects a CQ with no stem and no parts", () => {
    const result = validateQuestionDraft(baseDraft({}));
    expect(result.ok).toBe(false);
  });
});

describe("SHAPE_STORAGE_TYPE", () => {
  it("stores every shape as an MCQ or CQ row", () => {
    expect(SHAPE_STORAGE_TYPE).toEqual({
      pair: "CQ",
      topic: "CQ",
      mcq: "MCQ",
      matching: "CQ",
      table: "CQ",
      parts: "CQ",
      gap_fill: "CQ",
      table_completion: "CQ",
    });
  });
});

describe("sectionTypesForClassSubject", () => {
  it("offers the owner's types to a class sharing its curriculum", async () => {
    const ownerTypes = await sectionTypesForClassSubject(
      state.ownerId,
      state.subjectId,
    );
    const aliasTypes = await sectionTypesForClassSubject(
      state.aliasId,
      state.subjectId,
    );
    expect(ownerTypes.map((type) => type.key)).toContain(state.typeKey);
    expect(aliasTypes.map((type) => type.key)).toContain(state.typeKey);
    expect(aliasTypes).toHaveLength(ownerTypes.length);
  });

  it("does not offer them to another class", async () => {
    const otherTypes = await sectionTypesForClassSubject(
      state.otherId,
      state.subjectId,
    );
    expect(otherTypes.map((type) => type.key)).not.toContain(state.typeKey);
  });

  it("resolves a chosen key for the alias class", async () => {
    const type = await questionTypeForClassSubject(
      state.typeKey,
      state.aliasId,
      state.subjectId,
    );
    expect(type?.id).toBe(state.typeId);
  });

  it("returns the fallback for a shape", async () => {
    const type = await defaultQuestionTypeForShape(
      state.aliasId,
      state.subjectId,
      "parts",
    );
    expect(type?.key).toBe(state.typeKey);
  });
});
