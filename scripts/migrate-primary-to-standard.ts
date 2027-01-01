import * as crypto from "crypto";
import { PrismaClient } from "@prisma/client";

const p = new PrismaClient();
const DRY_RUN = process.argv.includes("--dry-run");

const KIND_ALIASES: Record<string, string> = {
  correct_incorrect: "true_false",
  make_sentences: "sentence_making",
  meaningful_sentence: "sentence_making",
  verbs: "right_form_of_verbs",
  right_form: "right_form_of_verbs",
  passage: "seen_passage",
  comprehension: "comprehension_question",
  application: "letter",
  one_word: "short_written",
  synonym: "vocabulary",
  colloquial: "short_written",
  adjectives: "parts_of_speech",
  singular_plural: "short_written",
  notice: "letter",
  main_idea: "summary_bn",
  math_problem: "long_written",
  draw_shapes: "short_written",
  numbers_to_words: "short_written",
  numbers_in_figures: "short_written",
  order_numbers: "short_written",
  addition: "add_subtract",
  subtraction: "add_subtract",
  next_number: "short_written",
  tick_smaller: "short_written",
  fill_blank_numbers: "fill_blank",
  conjunct_split: "conjunct",
  days_of_week: "short_written",
  alphabet_order: "rearrange",
  word_from_letters: "short_written",
};

function stripTags(s: string): string {
  return String(s ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function fp(type: string, payload: any): string {
  const raw = JSON.stringify({ type, stem: stripTags(payload.stem || ""), parts: (payload.parts || []).map((x: any) => stripTags(x.text || "")), options: (payload.options || []).map((x: string) => stripTags(x)), mc: payload.matchingColumns });
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function padOptions(opts: string[]): string[] {
  const clean = opts.map((o) => String(o ?? "").trim());
  while (clean.length < 4) clean.push("");
  return clean.slice(0, 4);
}

async function main() {
  const sectionTypes = await p.primarySectionType.findMany({ select: { id: true, key: true } });
  const validKeys = new Set(sectionTypes.map((s) => s.key));
  const stIdByKey = new Map(sectionTypes.map((s) => [s.key, s.id]));

  const resolveKey = (rawKind: string | undefined, fallback: string): string => {
    const k = (rawKind ?? "").trim();
    if (validKeys.has(k)) return k;
    if (k in KIND_ALIASES && validKeys.has(KIND_ALIASES[k])) return KIND_ALIASES[k];
    return fallback;
  };

  // 1. Convert all GROUP questions
  const groupQuestions = await p.question.findMany({
    where: { type: "GROUP", deletedAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

  console.log(`Found ${groupQuestions.length} GROUP questions (DRY_RUN=${DRY_RUN})`);

  let convertedMcq = 0;
  let splitExtraMcq = 0;
  let convertedMatching = 0;
  let convertedCq = 0;
  let skippedEmpty = 0;
  const targetsNeeded = new Map<string, { sectionTypeId: string; classId: string; subjectId: string }>();

  const registerTarget = (key: string, classId: string, subjectId: string) => {
    const stId = stIdByKey.get(key);
    if (!stId) return;
    targetsNeeded.set(`${stId}|${classId}|${subjectId}`, { sectionTypeId: stId, classId, subjectId });
  };

  for (const q of groupQuestions) {
    const pl = (q.payload ?? {}) as any;
    const rawKind = String(pl.groupKind ?? q.questionTypeKey ?? "short_written");
    const items = Array.isArray(pl.items) ? pl.items : [];
    const perMarks = typeof pl.perItemMarks === "number" && pl.perItemMarks > 0 ? pl.perItemMarks : 1;

    if (items.length === 0) {
      skippedEmpty++;
      continue;
    }

    if (rawKind === "mcq") {
      const qtk = resolveKey("mcq", "bohunirbachoni");
      registerTarget(qtk, q.classId, q.subjectId);

      // Item 0 updates existing Question row
      const buildMcqPayload = (it: any) => ({
        stem: String(it.prompt ?? "").trim() || "(Question)",
        options: padOptions(Array.isArray(it.options) ? it.options : []),
        correctIndex: typeof it.correctIndex === "number" ? it.correctIndex : -1,
        explanation: String(it.answer ?? "").trim() || undefined,
      });

      const firstPayload = buildMcqPayload(items[0]);
      const firstFp = fp("MCQ", firstPayload);
      const firstSearch = [stripTags(firstPayload.stem), ...firstPayload.options.map(stripTags)].filter(Boolean).join(" ").slice(0, 4000);

      if (!DRY_RUN) {
        try {
          await p.question.update({
            where: { id: q.id },
            data: {
              type: "MCQ",
              questionTypeKey: qtk,
              marks: perMarks,
              payload: firstPayload,
              searchText: firstSearch,
              fingerprint: firstFp,
            },
          });
        } catch (e: any) {
          if (e?.code === "P2002") {
            await p.question.update({
              where: { id: q.id },
              data: {
                type: "MCQ",
                questionTypeKey: qtk,
                marks: perMarks,
                payload: firstPayload,
                searchText: firstSearch,
                fingerprint: `${firstFp.slice(0, 56)}_${q.id.slice(-7)}`,
              },
            });
          } else throw e;
        }
        // Update any PaperItem snapshots pointing to q.id
        const pItems = await p.paperItem.findMany({ where: { questionId: q.id } });
        for (const pi of pItems) {
          const snap = (pi.snapshot ?? {}) as any;
          await p.paperItem.update({
            where: { id: pi.id },
            data: {
              marks: perMarks,
              snapshot: { ...snap, type: "MCQ", questionTypeKey: qtk, marks: perMarks, payload: firstPayload },
            },
          });
        }
      }
      convertedMcq++;

      // Items 1..N-1 become new MCQ questions
      for (let i = 1; i < items.length; i++) {
        const subPl = buildMcqPayload(items[i]);
        const subFp = fp("MCQ", subPl);
        const subSearch = [stripTags(subPl.stem), ...subPl.options.map(stripTags)].filter(Boolean).join(" ").slice(0, 4000);
        if (!DRY_RUN) {
          try {
            await p.question.create({
              data: {
                institutionId: q.institutionId,
                classSubjectId: q.classSubjectId,
                classId: q.classId,
                subjectId: q.subjectId,
                chapterId: q.chapterId,
                lessonId: q.lessonId,
                type: "MCQ",
                questionTypeKey: qtk,
                language: q.language,
                difficulty: q.difficulty,
                status: q.status,
                marks: perMarks,
                payload: subPl,
                searchText: subSearch,
                fingerprint: subFp,
                source: q.source,
                sourceType: q.sourceType,
                unlisted: q.unlisted,
                createdById: q.createdById,
              },
            });
          } catch (e: any) {
            if (e?.code !== "P2002") throw e;
          }
        }
        splitExtraMcq++;
      }
      continue;
    }

    if (rawKind === "matching" || rawKind === "line_matching") {
      const qtk = resolveKey(rawKind, "matching_columns");
      registerTarget(qtk, q.classId, q.subjectId);
      const rows = items
        .map((it: any) => [String(it.prompt ?? "").trim(), String(it.answer ?? "").trim()])
        .filter((r: string[]) => r[0] || r[1]);
      if (rows.length === 0) {
        skippedEmpty++;
        continue;
      }
      const cqPayload = {
        stem: "",
        parts: [],
        matchingColumns: { rows },
      };
      const newMarks = rows.length * perMarks;
      const newFp = fp("CQ", cqPayload);
      const newSearch = rows.flat().map(stripTags).filter(Boolean).join(" ").slice(0, 4000);
      if (!DRY_RUN) {
        try {
          await p.question.update({
            where: { id: q.id },
            data: { type: "CQ", questionTypeKey: qtk, marks: newMarks, payload: cqPayload, searchText: newSearch, fingerprint: newFp },
          });
        } catch (e: any) {
          if (e?.code === "P2002") {
            await p.question.update({
              where: { id: q.id },
              data: { type: "CQ", questionTypeKey: qtk, marks: newMarks, payload: cqPayload, searchText: newSearch, fingerprint: `${newFp.slice(0, 56)}_${q.id.slice(-7)}` },
            });
          } else throw e;
        }
        const pItems = await p.paperItem.findMany({ where: { questionId: q.id } });
        for (const pi of pItems) {
          const snap = (pi.snapshot ?? {}) as any;
          await p.paperItem.update({
            where: { id: pi.id },
            data: {
              marks: newMarks,
              snapshot: { ...snap, type: "CQ", questionTypeKey: qtk, marks: newMarks, payload: cqPayload },
            },
          });
        }
      }
      convertedMatching++;
      continue;
    }

    // All other GROUP kinds -> CQ with parts
    const qtk = resolveKey(rawKind, "short_written");
    registerTarget(qtk, q.classId, q.subjectId);

    const parts = items
      .map((it: any, idx: number) => ({
        key: String.fromCharCode(97 + (idx % 26)),
        text: String(it.prompt ?? "").trim() || String(it.answer ?? "").trim(),
        marks: perMarks,
        answer: String(it.answer ?? "").trim(),
      }))
      .filter((pt: any) => pt.text.length > 0);

    if (parts.length === 0) {
      skippedEmpty++;
      continue;
    }

    const cqPayload = {
      stem: String(pl.stimulus ?? pl.passage ?? "").trim(),
      parts,
    };
    const newMarks = parts.reduce((sum: number, pt: any) => sum + pt.marks, 0);
    const newFp = fp("CQ", cqPayload);
    const newSearch = [stripTags(cqPayload.stem), ...parts.map((pt: any) => stripTags(pt.text))].filter(Boolean).join(" ").slice(0, 4000);

    if (!DRY_RUN) {
      try {
        await p.question.update({
          where: { id: q.id },
          data: { type: "CQ", questionTypeKey: qtk, marks: newMarks, payload: cqPayload, searchText: newSearch, fingerprint: newFp },
        });
      } catch (e: any) {
        if (e?.code === "P2002") {
          await p.question.update({
            where: { id: q.id },
            data: { type: "CQ", questionTypeKey: qtk, marks: newMarks, payload: cqPayload, searchText: newSearch, fingerprint: `${newFp.slice(0, 56)}_${q.id.slice(-7)}` },
          });
        } else throw e;
      }
      const pItems = await p.paperItem.findMany({ where: { questionId: q.id } });
      for (const pi of pItems) {
        const snap = (pi.snapshot ?? {}) as any;
        await p.paperItem.update({
          where: { id: pi.id },
          data: {
            marks: newMarks,
            snapshot: { ...snap, type: "CQ", questionTypeKey: qtk, marks: newMarks, payload: cqPayload },
          },
        });
      }
    }
    convertedCq++;
  }

  // 2. Link PrimarySectionTypeTargets
  if (!DRY_RUN && targetsNeeded.size > 0) {
    await p.primarySectionTypeTarget.createMany({
      data: Array.from(targetsNeeded.values()).map((t) => ({ ...t, isDefault: false })),
      skipDuplicates: true,
    });
  }

  // 3. Convert MIXED ExamSlots and Papers to CQ
  const mixedSlots = await p.examSlot.findMany({ where: { paperType: "MIXED" } });
  const mixedPapers = await p.paper.findMany({ where: { paperType: "MIXED" } });
  let slotsConverted = 0;
  let slotsMerged = 0;

  if (!DRY_RUN) {
    for (const slot of mixedSlots) {
      const existingCq = await p.examSlot.findFirst({
        where: { examId: slot.examId, classId: slot.classId, subjectId: slot.subjectId, paperType: "CQ" },
      });
      if (existingCq) {
        await p.paper.updateMany({ where: { slotId: slot.id }, data: { slotId: existingCq.id } });
        await p.examSlot.delete({ where: { id: slot.id } });
        slotsMerged++;
      } else {
        await p.examSlot.update({ where: { id: slot.id }, data: { paperType: "CQ" } });
        slotsConverted++;
      }
    }
    await p.paper.updateMany({ where: { paperType: "MIXED" }, data: { paperType: "CQ" } });
  }

  console.log({
    DRY_RUN,
    convertedMcq,
    splitExtraMcq,
    convertedMatching,
    convertedCq,
    skippedEmpty,
    targetsNeeded: targetsNeeded.size,
    mixedSlots: mixedSlots.length,
    mixedPapers: mixedPapers.length,
    slotsConverted,
    slotsMerged,
  });
}

main().finally(() => p.$disconnect());
