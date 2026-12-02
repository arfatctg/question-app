import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { GROUP_KIND_LIST } from "@/lib/group-kinds";
import { loadGroupPool } from "@/lib/group-queries";
import { isGroupPayload, parseQuestionPayload } from "@/lib/questions";
import {
  loadSectionTypes,
  sectionTypeForTarget,
  sectionTypesForClassSubject,
  sectionTypesForSubject,
} from "@/lib/section-types";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const baseLevel = 80_000 + Math.floor(Math.random() * 5_000);

const state: {
  schoolAId: string;
  schoolBId: string;
  classId: string;
  otherClassId: string;
  subjectId: string;
  otherSubjectId: string;
  classSubjectId: string;
  sectionTypeKey: string;
  sectionTypeId: string;
  questionIds: string[];
} = {
  schoolAId: "",
  schoolBId: "",
  classId: "",
  otherClassId: "",
  subjectId: "",
  otherSubjectId: "",
  classSubjectId: "",
  sectionTypeKey: `m23_custom_${suffix}`,
  sectionTypeId: "",
  questionIds: [],
};

function sectionPayload(prompt: string, answer = "উত্তর") {
  return {
    groupKind: "word_meaning",
    shape: "pair",
    label: "Word meaning",
    labelBn: "শব্দার্থ",
    defaultInstruction: "Write the meaning of the following words:",
    defaultInstructionBn: "নিচের শব্দগুলোর অর্থ লিখ:",
    items: [{ prompt, answer }],
    perItemMarks: 1,
    choose: null,
  };
}

async function makeSection(input: {
  institutionId: string | null;
  status: "DRAFT" | "PUBLISHED";
  prompt: string;
  groupKind?: string | null;
  deleted?: boolean;
}) {
  const question = await db.question.create({
    data: {
      institutionId: input.institutionId,
      classId: state.classId,
      subjectId: state.subjectId,
      classSubjectId: state.classSubjectId,
      type: "GROUP",
      status: input.status,
      language: "BN",
      marks: 1,
      payload: sectionPayload(input.prompt),
      groupKind:
        input.groupKind === null ? null : (input.groupKind ?? "word_meaning"),
      unlisted: false,
      ...(input.deleted ? { deletedAt: new Date() } : {}),
    },
    select: { id: true },
  });
  state.questionIds.push(question.id);
  return question.id;
}

function poolPrompts(pool: Record<string, { prompt: string }[]>, kind: string) {
  return (pool[kind] ?? []).map((item) => item.prompt);
}

beforeAll(async () => {
  const [schoolA, schoolB] = await Promise.all([
    db.institution.create({
      data: {
        name: `Primary A ${suffix}`,
        slug: `m23-a-${suffix}`,
        code: `M23-A-${suffix}`,
        type: "SCHOOL",
      },
    }),
    db.institution.create({
      data: {
        name: `Primary B ${suffix}`,
        slug: `m23-b-${suffix}`,
        code: `M23-B-${suffix}`,
        type: "SCHOOL",
      },
    }),
  ]);
  state.schoolAId = schoolA.id;
  state.schoolBId = schoolB.id;

  const [klass, otherClass] = await Promise.all([
    db.class.create({
      data: { name: `Primary Class ${suffix}`, nameBn: "প্রাথমিক", level: baseLevel },
      select: { id: true },
    }),
    db.class.create({
      data: {
        name: `Primary Class B ${suffix}`,
        nameBn: "প্রাথমিক খ",
        level: baseLevel + 1,
      },
      select: { id: true },
    }),
  ]);
  state.classId = klass.id;
  state.otherClassId = otherClass.id;

  const subject = await db.subject.create({
    data: {
      name: `Primary Subject ${suffix}`,
      nameBn: "বিষয়",
      code: `M23-${suffix}`,
    },
    select: { id: true },
  });
  state.subjectId = subject.id;

  const otherSubject = await db.subject.create({
    data: {
      name: `Primary Other Subject ${suffix}`,
      nameBn: "অন্য বিষয়",
      code: `M23B-${suffix}`,
    },
    select: { id: true },
  });
  state.otherSubjectId = otherSubject.id;

  const [link] = await Promise.all([
    db.classSubject.create({
      data: { classId: klass.id, subjectId: subject.id },
      select: { id: true },
    }),
    db.classSubject.create({
      data: { classId: otherClass.id, subjectId: subject.id },
      select: { id: true },
    }),
    db.classSubject.create({
      data: { classId: klass.id, subjectId: otherSubject.id },
      select: { id: true },
    }),
  ]);
  state.classSubjectId = link.id;

  // One admin-defined type, mapped to a class + subject pair.
  const type = await db.primarySectionType.create({
    data: {
      key: state.sectionTypeKey,
      label: "M23 custom",
      labelBn: "এম২৩ কাস্টম",
      instruction: "Write one:",
      instructionBn: "একটি লিখ:",
      shape: "PAIR",
      perItemMarks: 1,
      defaultChoose: 2,
      order: 500,
      targets: {
        create: [
          { classId: klass.id, subjectId: subject.id },
          { classId: otherClass.id, subjectId: subject.id },
        ],
      },
    },
    select: { id: true },
  });
  state.sectionTypeId = type.id;

  await makeSection({
    institutionId: null,
    status: "PUBLISHED",
    prompt: `m23 global published ${suffix}`,
  });
  await makeSection({
    institutionId: null,
    status: "DRAFT",
    prompt: `m23 global draft ${suffix}`,
  });
  await makeSection({
    institutionId: schoolA.id,
    status: "PUBLISHED",
    prompt: `m23 own published ${suffix}`,
  });
  await makeSection({
    institutionId: schoolA.id,
    status: "DRAFT",
    prompt: `m23 own draft ${suffix}`,
  });
  await makeSection({
    institutionId: schoolB.id,
    status: "PUBLISHED",
    prompt: `m23 other tenant ${suffix}`,
  });
  await makeSection({
    institutionId: schoolA.id,
    status: "PUBLISHED",
    prompt: `m23 own deleted ${suffix}`,
    deleted: true,
  });
  await makeSection({
    institutionId: null,
    status: "PUBLISHED",
    prompt: `m23 no kind ${suffix}`,
    groupKind: null,
  });
  await makeSection({
    institutionId: null,
    status: "PUBLISHED",
    prompt: `m23 matching ${suffix}`,
    groupKind: "matching",
  });
});

afterAll(async () => {
  await db.question
    .deleteMany({ where: { id: { in: state.questionIds } } })
    .catch(() => undefined);
  await db.primarySectionType
    .delete({ where: { id: state.sectionTypeId } })
    .catch(() => undefined);
  await db.classSubject
    .deleteMany({
      where: { subjectId: { in: [state.subjectId, state.otherSubjectId] } },
    })
    .catch(() => undefined);
  await db.class
    .deleteMany({ where: { id: { in: [state.classId, state.otherClassId] } } })
    .catch(() => undefined);
  await db.subject
    .deleteMany({
      where: { id: { in: [state.subjectId, state.otherSubjectId] } },
    })
    .catch(() => undefined);
  await db.institution
    .deleteMany({ where: { id: { in: [state.schoolAId, state.schoolBId] } } })
    .catch(() => undefined);
});

describe("section type registry", () => {
  it("keeps every built-in kind available to the picker", async () => {
    const types = await loadSectionTypes();
    for (const def of GROUP_KIND_LIST) {
      const type = types.find((entry) => entry.key === def.key);
      expect(type, def.key).toBeDefined();
      expect(type?.labelBn).toBe(def.labelBn);
      expect(type?.shape).toBe(def.shape);
    }
  });

  it("maps an admin-defined type to the class and subject pairs it lists", async () => {
    const offered = await sectionTypesForSubject(baseLevel, state.subjectId);
    expect(offered.map((entry) => entry.key)).toContain(state.sectionTypeKey);
    expect(offered.map((entry) => entry.key)).not.toContain("word_meaning");

    const resolved = await sectionTypeForTarget(
      state.sectionTypeKey,
      baseLevel,
      state.subjectId,
    );
    expect(resolved?.labelBn).toBe("এম২৩ কাস্টম");
    expect(resolved?.targets).toContainEqual({
      classId: state.classId,
      subjectId: state.subjectId,
      level: baseLevel,
      isDefault: false,
    });

    expect(
      await sectionTypeForTarget(state.sectionTypeKey, baseLevel + 2, state.subjectId),
    ).toBeNull();
    expect(
      await sectionTypeForTarget(state.sectionTypeKey, baseLevel, state.otherSubjectId),
    ).toBeNull();
    expect(
      await sectionTypesForSubject(baseLevel, state.otherSubjectId),
    ).toHaveLength(0);
    expect(
      await sectionTypeForTarget("word_meaning", baseLevel, state.subjectId),
    ).toBeNull();
  });

  it("preselects only the targets flagged as default for the class+subject", async () => {
    await db.primarySectionTypeTarget.updateMany({
      where: {
        sectionTypeId: state.sectionTypeId,
        classId: state.classId,
        subjectId: state.subjectId,
      },
      data: { isDefault: true },
    });

    const offered = await sectionTypesForClassSubject(
      state.classId,
      state.subjectId,
    );
    expect(
      offered
        .filter((type) => type.defaultSelected)
        .map((type) => type.id),
    ).toEqual([state.sectionTypeId]);
  });
});

describe("builder pool", () => {
  it("offers published global sections, the school's own and nothing else", async () => {
    const pool = await loadGroupPool({
      institutionId: state.schoolAId,
      classId: state.classId,
      subjectId: state.subjectId,
    });
    const prompts = poolPrompts(pool, "word_meaning");

    expect(prompts).toContain(`m23 global published ${suffix}`);
    expect(prompts).toContain(`m23 own published ${suffix}`);
    expect(prompts).toContain(`m23 own draft ${suffix}`);
    expect(prompts).not.toContain(`m23 global draft ${suffix}`);
    expect(prompts).not.toContain(`m23 other tenant ${suffix}`);
    expect(prompts).not.toContain(`m23 own deleted ${suffix}`);
    expect(prompts).not.toContain(`m23 no kind ${suffix}`);
    expect(poolPrompts(pool, "matching")).toContain(`m23 matching ${suffix}`);
  });

  it("keeps the section's saved metadata with its items", async () => {
    const pool = await loadGroupPool({
      institutionId: state.schoolAId,
      classId: state.classId,
      subjectId: state.subjectId,
    });
    const entry = pool.word_meaning?.find(
      (item) => item.prompt === `m23 global published ${suffix}`,
    );
    expect(entry?.answer).toBe("উত্তর");
  });
});

describe("saved institution section", () => {
  it("round-trips the payload, survives an edit, and leaves the pool when deleted", async () => {
    const id = await makeSection({
      institutionId: state.schoolAId,
      status: "PUBLISHED",
      prompt: `m23 lifecycle ${suffix}`,
    });

    const created = await db.question.findUniqueOrThrow({ where: { id } });
    const parsed = parseQuestionPayload(created.payload);
    expect(parsed).not.toBeNull();
    if (!parsed || !isGroupPayload(parsed)) return;
    const payload = parsed;
    expect(payload.shape).toBe("pair");
    expect(payload.labelBn).toBe("শব্দার্থ");
    expect(payload.defaultInstructionBn).toBe("নিচের শব্দগুলোর অর্থ লিখ:");
    expect(created.unlisted).toBe(false);
    expect(created.status).toBe("PUBLISHED");

    await db.question.update({
      where: { id },
      data: {
        payload: {
          ...payload,
          items: [{ prompt: `m23 lifecycle edited ${suffix}`, answer: "নতুন" }],
        },
      },
    });
    const pool = await loadGroupPool({
      institutionId: state.schoolAId,
      classId: state.classId,
      subjectId: state.subjectId,
    });
    expect(poolPrompts(pool, "word_meaning")).toContain(
      `m23 lifecycle edited ${suffix}`,
    );
    expect(poolPrompts(pool, "word_meaning")).not.toContain(
      `m23 lifecycle ${suffix}`,
    );

    await db.question.update({
      where: { id },
      data: { deletedAt: new Date(), status: "ARCHIVED" },
    });
    const afterDelete = await loadGroupPool({
      institutionId: state.schoolAId,
      classId: state.classId,
      subjectId: state.subjectId,
    });
    expect(poolPrompts(afterDelete, "word_meaning")).not.toContain(
      `m23 lifecycle edited ${suffix}`,
    );
  });
});
