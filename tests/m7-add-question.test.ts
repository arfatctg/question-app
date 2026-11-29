import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { buildFingerprint } from "@/lib/question-fingerprint";
import { extractionQuestions } from "@/lib/ai/extract";
import {
  cqPartLabel,
  emptyDraft,
  groupRichImages,
  isCqPayload,
  parseQuestionPayload,
  questionExcerpt,
  readDraftFromForm,
  sanitizeRichHtml,
  stripHtml,
  validateQuestionDraft,
} from "@/lib/questions";
import {
  consumeQuota,
  featureLimit,
  questionCapacity,
  QUOTA,
  quotaWindow,
  readQuota,
  releaseQuota,
} from "@/lib/quota";
import { tenantOrGlobalWhere, tenantWhere } from "@/lib/tenant-scope";

describe("sanitizeRichHtml", () => {
  it("keeps the allowed subset and drops attributes", () => {
    expect(
      sanitizeRichHtml('<p class="x" onclick="alert(1)">Hi <b>there</b></p>'),
    ).toBe("<p>Hi <strong>there</strong></p>");
  });

  it("never stores a javascript: link as markup", () => {
    const output = sanitizeRichHtml(
      '<a href="javascript:alert(1)">tap</a>',
    );
    expect(output).not.toContain("<a");
    expect(output).not.toContain("javascript:");
  });

  it("drops script tags but keeps surrounding text as text", () => {
    const output = sanitizeRichHtml("<script>bad()</script>safe");
    expect(output).not.toContain("<script");
    expect(output).toContain("safe");
  });

  it("preserves Bengali text", () => {
    expect(sanitizeRichHtml("<p>নদী ও প্রকৃতি</p>")).toBe("<p>নদী ও প্রকৃতি</p>");
  });

  it("keeps an inline question image and rebuilds it without other attributes", () => {
    expect(
      sanitizeRichHtml(
        '<p>See the figure</p><figure><img src="/uploads/questions/lx1-a2b3.png" onerror="alert(1)" alt="River"></figure>',
      ),
    ).toBe(
      '<p>See the figure</p><img src="/uploads/questions/lx1-a2b3.png" alt="River">',
    );
  });

  it("strips images from anywhere but our own question uploads", () => {
    for (const src of [
      "https://evil.test/x.png",
      "/uploads/books/x.png",
      "/uploads/questions/../secret.png",
      "/uploads/questions/x.svg",
      "javascript:alert(1)",
    ]) {
      expect(sanitizeRichHtml(`<p>a</p><img src="${src}">`)).toBe("<p>a</p>");
    }
  });
});

describe("groupRichImages", () => {
  const a = '<img src="/uploads/questions/a.png" alt="">';
  const b = '<img src="/uploads/questions/b.png" alt="">';

  it("puts pictures that sit next to each other into one row", () => {
    expect(groupRichImages(`© ${a} ${b} ০°C`)).toBe(
      `© <span class="rich-img-row">${a} ${b}</span> ০°C`,
    );
  });

  it("joins across a line break and keeps separate paragraphs apart", () => {
    expect(groupRichImages(`${a}<br>${b}`)).toBe(
      `<span class="rich-img-row">${a} ${b}</span>`,
    );
    expect(groupRichImages(`<p>${a}</p><p>${b}</p>`)).toBe(
      `<p>${a}</p><p>${b}</p>`,
    );
  });

  it("leaves a single picture alone and tolerates text between pictures", () => {
    expect(groupRichImages(`<p>See ${a}</p>`)).toBe(`<p>See ${a}</p>`);
    expect(groupRichImages(`${a} text ${b}`)).toBe(`${a} text ${b}`);
  });
});

describe("cqPartLabel", () => {
  it("uses Bengali letters only for Bengali questions", () => {
    expect(cqPartLabel("a", true)).toBe("ক");
    expect(cqPartLabel("c", true)).toBe("গ");
    expect(cqPartLabel("a", false)).toBe("a");
  });
});

describe("validateQuestionDraft", () => {
  it("accepts a complete MCQ and sanitises every field", () => {
    const result = validateQuestionDraft({
      ...emptyDraft("MCQ"),
      stem: "<p>What is 2 + 2?</p>",
      options: ["1", "2", "4", "5"].map((value) => `<p>${value}</p>`),
      correctIndex: 2,
      marks: 1,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.marks).toBe(1);
    expect(result.searchText).toContain("What is 2 + 2?");
  });

  it("rejects an MCQ with an empty option", () => {
    const result = validateQuestionDraft({
      ...emptyDraft("MCQ"),
      stem: "Stem",
      options: ["a", "  ", "c", "d"],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/Option B/);
  });

  it("rejects an out-of-range correct option", () => {
    const result = validateQuestionDraft({
      ...emptyDraft("MCQ"),
      stem: "Stem",
      options: ["a", "b", "c", "d"],
      correctIndex: 7,
    });
    expect(result.ok).toBe(false);
  });

  it("accepts an MCQ whose answer is not marked", () => {
    const result = validateQuestionDraft({
      ...emptyDraft("MCQ"),
      stem: "Stem",
      options: ["a", "b", "c", "d"],
      correctIndex: -1,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payload).toMatchObject({ correctIndex: -1 });
  });

  it("round-trips an unmarked MCQ payload without marking option A", () => {
    const parsed = parseQuestionPayload({
      stem: "Stem",
      options: ["a", "b", "c", "d"],
      correctIndex: -1,
    });
    expect(parsed).toMatchObject({ correctIndex: -1 });
  });

  it("reads a missing correct option from a form as unmarked", () => {
    const form = new FormData();
    form.set("type", "MCQ");
    form.set("stem", "Stem");
    form.set("option_0", "a");
    form.set("option_1", "b");
    form.set("option_2", "c");
    form.set("option_3", "d");
    expect(readDraftFromForm(form).correctIndex).toBe(-1);
  });

  it("sums CQ part marks and keeps answers", () => {
    const draft = emptyDraft("CQ");
    draft.stem = "<p>Explain photosynthesis (ক)</p>";
    draft.parts = [
      {
        key: "a",
        text: "<p>Define it.</p>",
        marks: 2,
        answer: "<p>Green plants.</p>",
        kind: "text",
        options: [],
        correctIndex: -1,
      },
      {
        key: "b",
        text: "<p>State two factors.</p>",
        marks: 3,
        answer: "",
        kind: "text",
        options: [],
        correctIndex: -1,
      },
      {
        key: "c",
        text: "",
        marks: 1,
        answer: "",
        kind: "text",
        options: [],
        correctIndex: -1,
      },
    ];
    const result = validateQuestionDraft(draft);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.marks).toBe(5);
    expect(result.payload).toMatchObject({
      parts: [
        { key: "a", marks: 2, answer: "<p>Green plants.</p>" },
        { key: "b", marks: 3 },
      ],
    });
  });

  it("accepts a part-less CQ and uses its marks", () => {
    const result = validateQuestionDraft({
      ...emptyDraft("CQ"),
      stem: "<p>Project work</p>",
      marks: 10,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.marks).toBe(10);
    expect(result.payload).toEqual({ stem: "<p>Project work</p>", parts: [] });
  });

  it("validates an MCQ part and round-trips it through the payload", () => {
    const draft = emptyDraft("CQ");
    draft.stem = "<p>Read the passage.</p>";
    draft.parts = [
      {
        key: "a",
        text: "<p>Where was he born?</p>",
        marks: 1,
        answer: "",
        kind: "mcq",
        options: [
          "<p>Dhaka</p>",
          "<p>Khulna</p>",
          "<p>Sylhet</p>",
          "<p>Rajshahi</p>",
        ],
        correctIndex: 1,
      },
    ];

    const result = validateQuestionDraft(draft);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.marks).toBe(1);

    const parsed = parseQuestionPayload(result.payload);
    expect(parsed && isCqPayload(parsed)).toBe(true);
    if (!parsed || !isCqPayload(parsed)) return;
    expect(parsed.parts[0]).toMatchObject({
      key: "a",
      marks: 1,
      correctIndex: 1,
      options: ["<p>Dhaka</p>", "<p>Khulna</p>", "<p>Sylhet</p>", "<p>Rajshahi</p>"],
    });
    expect(parsed.parts[0].answer).toBeUndefined();
  });

  it("accepts an MCQ part with no marked option", () => {
    const draft = emptyDraft("CQ");
    draft.stem = "<p>Read the passage.</p>";
    draft.parts = [
      {
        key: "b",
        text: "<p>Why did he leave?</p>",
        marks: 2,
        answer: "",
        kind: "mcq",
        options: ["<p>One</p>", "<p>Two</p>", "<p>Three</p>", "<p>Four</p>"],
        correctIndex: -1,
      },
    ];

    const result = validateQuestionDraft(draft);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const parsed = parseQuestionPayload(result.payload);
    expect(parsed && isCqPayload(parsed)).toBe(true);
    if (!parsed || !isCqPayload(parsed)) return;
    expect(parsed.parts[0]).toMatchObject({ key: "b", correctIndex: -1 });
  });

  it("reads a part-less CQ payload back", () => {
    expect(parseQuestionPayload({ stem: "<p>Project</p>", parts: [] })).toEqual({
      stem: "<p>Project</p>",
      parts: [],
    });
  });
});

describe("readDraftFromForm", () => {
  it("reads MCQ fields, including repeated option names", () => {
    const form = new FormData();
    form.set("type", "MCQ");
    form.set("stem", "Capital of Bangladesh?");
    form.set("option_0", "Dhaka");
    form.set("option_1", "Khulna");
    form.set("option_2", "Sylhet");
    form.set("option_3", "Rajshahi");
    form.set("correctIndex", "0");
    form.set("marks", "1");
    form.set("language", "EN");
    form.set("source", "Board 2024");

    const draft = readDraftFromForm(form);
    expect(draft.type).toBe("MCQ");
    expect(draft.language).toBe("EN");
    expect(draft.options).toEqual(["Dhaka", "Khulna", "Sylhet", "Rajshahi"]);
    expect(draft.correctIndex).toBe(0);
    expect(draft.marks).toBe(1);
    expect(draft.source).toBe("Board 2024");
  });

  it("reads CQ parts and their marks", () => {
    const form = new FormData();
    form.set("type", "CQ");
    form.set("stem", "Describe the river.");
    form.set("part_a", "What is it?");
    form.set("part_a_marks", "2");
    form.set("part_a_answer", "A river.");
    form.set("part_c", "Why important?");
    form.set("part_c_marks", "4");

    const draft = readDraftFromForm(form);
    expect(draft.type).toBe("CQ");
    expect(draft.parts.find((part) => part.key === "a")).toMatchObject({
      text: "What is it?",
      marks: 2,
      answer: "A river.",
    });
    expect(draft.parts.find((part) => part.key === "c")).toMatchObject({
      text: "Why important?",
      marks: 4,
    });
  });

  it("discovers parts past d and their MCQ options", () => {
    const form = new FormData();
    form.set("type", "CQ");
    form.set("stem", "Read the poem.");
    for (const key of ["a", "b", "c", "d", "e", "f"]) {
      form.set(`part_${key}`, `Part ${key}`);
      form.set(`part_${key}_marks`, "1");
    }
    form.set("part_f_kind", "mcq");
    form.set("part_f_option_0", "One");
    form.set("part_f_option_1", "Two");
    form.set("part_f_option_2", "Three");
    form.set("part_f_option_3", "Four");
    form.set("part_f_correctIndex", "2");

    const draft = readDraftFromForm(form);
    expect(draft.parts.map((part) => part.key)).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
      "f",
    ]);
    expect(draft.parts.find((part) => part.key === "f")).toMatchObject({
      kind: "mcq",
      correctIndex: 2,
      options: ["One", "Two", "Three", "Four"],
    });
  });

  it("returns no parts when the form has none", () => {
    const form = new FormData();
    form.set("type", "CQ");
    form.set("stem", "Project");
    form.set("marks", "10");

    const draft = readDraftFromForm(form);
    expect(draft.parts).toEqual([]);
    expect(draft.marks).toBe(10);
  });
});

describe("extractionQuestions", () => {
  it("revalidates a stored unmarked MCQ so it no longer blocks commit", () => {
    const draft = emptyDraft("MCQ");
    draft.stem = "<p>Which river flows through Dhaka?</p>";
    draft.options = ["<p>Buriganga</p>", "<p>Padma</p>", "<p>Meghna</p>", "<p>Jamuna</p>"];
    draft.correctIndex = -1;
    const stored = {
      id: "q1",
      draft,
      preview: "",
      // A job scanned before answers became optional.
      valid: false,
      error: "Choose the correct option.",
      fingerprint: null,
      questionId: null,
      chapterId: null,
      lessonId: null,
    };
    const [question] = extractionQuestions({ questions: [stored] });
    expect(question.valid).toBe(true);
    expect(question.error).toBeNull();
    expect(question.fingerprint).toBeTruthy();
  });
});

describe("fingerprints", () => {
  const payload = {
    stem: "<p>What is 2 + 2?</p>",
    options: ["<p>1</p>", "<p>2</p>", "<p>4</p>", "<p>5</p>"],
    correctIndex: 2,
  };

  it("ignores the marked option and whitespace", () => {
    const a = buildFingerprint("MCQ", payload);
    const b = buildFingerprint("MCQ", { ...payload, correctIndex: 0 });
    const c = buildFingerprint("MCQ", {
      ...payload,
      stem: "<p>  What is 2   + 2? </p>",
    });
    expect(a).toBe(b);
    expect(a).toBe(c);
  });

  it("changes with the wording", () => {
    expect(buildFingerprint("MCQ", payload)).not.toBe(
      buildFingerprint("MCQ", { ...payload, stem: "<p>What is 3 + 3?</p>" }),
    );
  });
});

describe("text helpers", () => {
  it("strips tags and entities", () => {
    expect(stripHtml("<p>নদী &amp; প্রকৃতি</p>")).toBe("নদী & প্রকৃতি");
  });

  it("shortens long excerpts with an ellipsis", () => {
    expect(questionExcerpt("<p>one two three four</p>", 9)).toBe("one two…");
  });
});

describe("quota maths", () => {
  it("reads numeric and string limits", () => {
    expect(featureLimit({ aiScansPerMonth: 40 }, "aiScansPerMonth")).toBe(40);
    expect(featureLimit({ aiScansPerMonth: "12" }, "aiScansPerMonth")).toBe(12);
    expect(featureLimit({}, "aiScansPerMonth")).toBeNull();
    expect(featureLimit({ aiScansPerMonth: -3 }, "aiScansPerMonth")).toBeNull();
    expect(featureLimit(null, "aiScansPerMonth")).toBeNull();
  });

  it("uses UTC calendar months", () => {
    const window = quotaWindow(new Date("2026-03-15T22:00:00Z"));
    expect(window.periodStart.toISOString()).toBe("2026-03-01T00:00:00.000Z");
    expect(window.periodEnd.toISOString()).toBe("2026-04-01T00:00:00.000Z");
  });
});

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const state: {
  schoolAId: string;
  schoolBId: string;
  planId: string;
  subscriptionAId: string;
  subscriptionBId: string;
  classId: string;
  subjectId: string;
  classSubjectId: string;
  questionAIds: string[];
  mediaAId: string;
  jobAId: string;
} = {} as never;

beforeAll(async () => {
  const [schoolA, schoolB] = await Promise.all([
    db.institution.create({
      data: {
        name: `Add Tenant A ${suffix}`,
        slug: `add-tenant-a-${suffix}`,
        code: `AT-A-${suffix}`,
        type: "SCHOOL",
      },
    }),
    db.institution.create({
      data: {
        name: `Add Tenant B ${suffix}`,
        slug: `add-tenant-b-${suffix}`,
        code: `AT-B-${suffix}`,
        type: "SCHOOL",
      },
    }),
  ]);
  state.schoolAId = schoolA.id;
  state.schoolBId = schoolB.id;

  const plan = await db.plan.create({
    data: {
      code: `add-plan-${suffix}`,
      name: `Add Plan ${suffix}`,
      priceBdt: 1000,
      durationDays: 365,
      maxQuestions: 3,
      features: { aiScansPerMonth: 2, aiVoicePerMonth: 1 },
    },
  });
  state.planId = plan.id;

  const periodEnd = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  const [subscriptionA, subscriptionB] = await Promise.all([
    db.subscription.create({
      data: { institutionId: schoolA.id, planId: plan.id, status: "ACTIVE", currentPeriodEnd: periodEnd },
    }),
    db.subscription.create({
      data: { institutionId: schoolB.id, planId: plan.id, status: "ACTIVE", currentPeriodEnd: periodEnd },
    }),
  ]);
  state.subscriptionAId = subscriptionA.id;
  state.subscriptionBId = subscriptionB.id;

  const klass = await db.class.create({
    data: { name: `Add Class ${suffix}`, nameBn: "সংযোজন", level: 991 },
  });
  const subject = await db.subject.create({
    data: { name: `Add Subject ${suffix}`, nameBn: "বিষয়", code: `AS-${suffix}` },
  });
  const classSubject = await db.classSubject.create({
    data: { classId: klass.id, subjectId: subject.id },
  });
  state.classId = klass.id;
  state.subjectId = subject.id;
  state.classSubjectId = classSubject.id;

  state.questionAIds = [];
  for (let index = 0; index < 3; index += 1) {
    const question = await db.question.create({
      data: {
        institutionId: schoolA.id,
        classId: klass.id,
        subjectId: subject.id,
        classSubjectId: classSubject.id,
        type: "MCQ",
        status: "PUBLISHED",
        payload: { stem: `<p>Question ${index}</p>`, options: ["a", "b", "c", "d"], correctIndex: 0 },
      },
    });
    state.questionAIds.push(question.id);
  }

  const media = await db.mediaAsset.create({
    data: {
      institutionId: schoolA.id,
      key: `questions/${suffix}.png`,
      url: `/public/uploads/questions/${suffix}.png`,
      mimeType: "image/png",
      size: 12,
    },
  });
  state.mediaAId = media.id;

  const job = await db.aiJob.create({
    data: {
      institutionId: schoolA.id,
      kind: "EXTRACT_PDF",
      status: "SUCCEEDED",
      output: { fileName: "paper.pdf", questions: [] },
    },
  });
  state.jobAId = job.id;
});

afterAll(async () => {
  await db.question.deleteMany({
    where: { classSubjectId: state.classSubjectId },
  });
  await db.aiJob.deleteMany({
    where: { institutionId: { in: [state.schoolAId, state.schoolBId] } },
  });
  await db.mediaAsset.deleteMany({
    where: { institutionId: { in: [state.schoolAId, state.schoolBId] } },
  });
  await db.subscription.deleteMany({ where: { planId: state.planId } });
  await db.plan.delete({ where: { id: state.planId } });
  await db.institution.deleteMany({
    where: { id: { in: [state.schoolAId, state.schoolBId] } },
  });
  await db.classSubject.delete({ where: { id: state.classSubjectId } });
  await db.class.delete({ where: { id: state.classId } });
  await db.subject.delete({ where: { id: state.subjectId } });
  await db.$disconnect();
});

describe("metered AI quota", () => {
  it("starts each institution at zero and caps at the plan limit", async () => {
    const fresh = await readQuota(state.schoolAId, QUOTA.extraction);
    expect(fresh).toMatchObject({ used: 0, limit: 2, remaining: 2 });

    const first = await consumeQuota(state.schoolAId, QUOTA.extraction);
    const second = await consumeQuota(state.schoolAId, QUOTA.extraction);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);

    const third = await consumeQuota(state.schoolAId, QUOTA.extraction);
    expect(third.ok).toBe(false);
    expect(third.limit).toBe(2);

    const after = await readQuota(state.schoolAId, QUOTA.extraction);
    expect(after).toMatchObject({ used: 2, remaining: 0 });
  });

  it("keeps counters separate per institution", async () => {
    const other = await readQuota(state.schoolBId, QUOTA.extraction);
    expect(other).toMatchObject({ used: 0, limit: 2 });
  });

  it("gives a use back when the provider call fails", async () => {
    await releaseQuota(state.schoolAId, QUOTA.extraction);
    const after = await readQuota(state.schoolAId, QUOTA.extraction);
    expect(after.used).toBe(1);
    expect(after.remaining).toBe(1);
  });

  it("applies a separate limit to voice", async () => {
    const voice = await readQuota(state.schoolAId, QUOTA.voice);
    expect(voice).toMatchObject({ used: 0, limit: 1 });
  });

  it("allows nothing without a subscription", async () => {
    const orphan = await db.institution.create({
      data: {
        name: `Add Orphan ${suffix}`,
        slug: `add-orphan-${suffix}`,
        code: `AT-O-${suffix}`,
        type: "SCHOOL",
      },
    });
    const result = await consumeQuota(orphan.id, QUOTA.extraction);
    expect(result.ok).toBe(false);
    expect(result.limit).toBe(0);
    await db.institution.delete({ where: { id: orphan.id } });
  });
});

describe("question capacity", () => {
  it("counts only the institution's own live questions", async () => {
    const capacity = await questionCapacity(state.schoolAId);
    expect(capacity.used).toBe(3);
    expect(capacity.limit).toBe(3);
  });

  it("refuses one more when the plan's question room is full", async () => {
    const capacity = await questionCapacity(state.schoolAId);
    expect(capacity.ok).toBe(false);
  });

  it("leaves the other institution untouched", async () => {
    const capacity = await questionCapacity(state.schoolBId);
    expect(capacity).toMatchObject({ ok: true, used: 0, limit: 3 });
  });

  it("ignores soft-deleted questions", async () => {
    await db.question.update({
      where: { id: state.questionAIds[0] },
      data: { deletedAt: new Date() },
    });
    const capacity = await questionCapacity(state.schoolAId, 1);
    expect(capacity.ok).toBe(true);
    expect(capacity.used).toBe(2);
  });
});

describe("tenant isolation of M7 records", () => {
  it("never returns another institution's extraction job", async () => {
    const forA = await db.aiJob.findFirst({
      where: { id: state.jobAId, institutionId: state.schoolAId },
    });
    const forB = await db.aiJob.findFirst({
      where: { id: state.jobAId, institutionId: state.schoolBId },
    });
    expect(forA?.id).toBe(state.jobAId);
    expect(forB).toBeNull();
  });

  it("never returns another institution's media", async () => {
    const forB = await db.mediaAsset.findFirst({
      where: { id: state.mediaAId, institutionId: state.schoolBId },
    });
    expect(forB).toBeNull();
  });

  it("lists only the institution's own questions, never the other tenant's", async () => {
    const visibleToA = await db.question.findMany({
      where: { ...tenantWhere(state.schoolAId), deletedAt: null },
      select: { id: true },
    });
    const visibleToB = await db.question.findMany({
      where: { ...tenantWhere(state.schoolBId), deletedAt: null },
      select: { id: true },
    });
    const aIds = visibleToA.map((row) => row.id);
    expect(aIds).toContain(state.questionAIds[1]);
    expect(aIds).not.toContain(state.questionAIds[0]);
    expect(visibleToB).toHaveLength(0);
  });

  it("shares global questions through the tenant-or-global scope only", async () => {
    const global = await db.question.create({
      data: {
        institutionId: null,
        classId: state.classId,
        subjectId: state.subjectId,
        classSubjectId: state.classSubjectId,
        type: "MCQ",
        status: "PUBLISHED",
        payload: { stem: "<p>Global</p>", options: ["a", "b", "c", "d"], correctIndex: 0 },
      },
    });

    const forB = await db.question.findMany({
      where: {
        ...tenantOrGlobalWhere(state.schoolBId),
        classSubjectId: state.classSubjectId,
        deletedAt: null,
      },
      select: { id: true },
    });
    expect(forB.map((row) => row.id)).toEqual([global.id]);

    const exclusiveToB = await db.question.findMany({
      where: { ...tenantWhere(state.schoolBId), deletedAt: null },
      select: { id: true },
    });
    expect(exclusiveToB).toHaveLength(0);
  });
});
