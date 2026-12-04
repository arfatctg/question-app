/**
 * Seeds the question-type registry from scripts/question-types.seed.json, offers
 * each type to the class+subject pairs the medhabi import covers, and links the
 * existing MCQ/CQ bank to its type.
 *
 * Usage:
 *   npx tsx scripts/seed-question-types.ts            (dry run)
 *   npx tsx scripts/seed-question-types.ts --apply
 *   npx tsx scripts/seed-question-types.ts --apply --relabel   (also resets labels/marks)
 *
 * Nothing is deleted: rows that cannot be matched keep a null questionTypeKey and
 * every question keeps its stored type and payload.
 */

import { existsSync, readFileSync } from "node:fs";
import { PrismaClient, type PrimarySectionShape } from "@prisma/client";
import { curriculumOwnerClassId } from "../src/lib/taxonomy-alias";

if (existsSync(".env")) process.loadEnvFile(".env");

const db = new PrismaClient();
const apply = process.argv.includes("--apply");
const relabel = process.argv.includes("--relabel");

const SEED_PATH = "scripts/question-types.seed.json";
const MAP_PATH = "scripts/medhabi-subjects.json";
const MIN_LEVEL = 6;
const MAX_LEVEL = 12;
const GENERIC_KEYS = ["bohunirbachoni", "srijonshil"];

type SeedType = {
  key: string;
  label: string;
  labelBn: string;
  shape: string;
  perItemMarks: number;
  order: number;
  /** Printed instruction when the type's name is not the whole instruction. */
  instruction?: string;
  instructionBn?: string;
  sourceLabels: string[];
};

type SeedFile = {
  version: number;
  types: SeedType[];
  subjects: Record<string, string[]>;
};

type MapSubject = {
  subjectId: string;
  levels: number[];
  appSubject: string | null;
};

function readJson<T>(path: string): T {
  if (!existsSync(path)) throw new Error(`Missing ${path}`);
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function storageType(shape: string): "MCQ" | "CQ" {
  return shape === "MCQ" ? "MCQ" : "CQ";
}

function pairKey(classId: string, subjectId: string) {
  return `${classId}:${subjectId}`;
}

async function main() {
  const seed = readJson<SeedFile>(SEED_PATH);
  const mapRaw = readJson<MapSubject[] | { subjects: MapSubject[] }>(MAP_PATH);
  const map = Array.isArray(mapRaw) ? mapRaw : mapRaw.subjects;

  console.log(
    `${apply ? "APPLY" : "DRY RUN"} · ${seed.types.length} type(s) in the seed · relabel ${relabel ? "on" : "off"}`,
  );

  type TypeRow = { id: string; key: string; shape: string; order: number };
  const existing = await db.primarySectionType.findMany({
    select: { id: true, key: true, shape: true, order: true },
  });
  const registry = new Map<string, TypeRow>(
    existing.map((row) => [
      row.key,
      { id: row.id, key: row.key, shape: row.shape, order: row.order },
    ]),
  );

  let created = 0;
  let relabeled = 0;
  const missing = seed.types.filter((type) => !registry.has(type.key));
  for (const type of missing) {
    if (apply) {
      const row = await db.primarySectionType.create({
        data: {
          key: type.key,
          label: type.label,
          labelBn: type.labelBn,
          instruction: type.instruction ?? type.label,
          instructionBn: type.instructionBn ?? type.labelBn,
          shape: type.shape as PrimarySectionShape,
          perItemMarks: type.perItemMarks,
          order: type.order,
          isActive: true,
        },
        select: { id: true, key: true, shape: true, order: true },
      });
      registry.set(row.key, row);
    } else {
      // Placeholder so the dry run counts targets and backfill as if created.
      registry.set(type.key, {
        id: `plan:${type.key}`,
        key: type.key,
        shape: type.shape,
        order: type.order,
      });
    }
    created += 1;
  }
  if (relabel && apply) {
    for (const type of seed.types) {
      const row = registry.get(type.key);
      if (!row) continue;
      await db.primarySectionType.update({
        where: { id: row.id },
        data: {
          label: type.label,
          labelBn: type.labelBn,
          ...(type.instruction ? { instruction: type.instruction } : {}),
          ...(type.instructionBn
            ? { instructionBn: type.instructionBn }
            : {}),
          shape: type.shape as PrimarySectionShape,
          perItemMarks: type.perItemMarks,
          order: type.order,
        },
      });
      relabeled += 1;
    }
  }
  console.log(
    `Types: ${created} ${apply ? "created" : "to create"} · ${relabeled} relabeled · ${existing.length} already present`,
  );

  // --- Targets ---------------------------------------------------------------
  const [subjects, classes, links] = await Promise.all([
    db.subject.findMany({ select: { id: true, code: true } }),
    db.class.findMany({
      where: { level: { gte: MIN_LEVEL, lte: MAX_LEVEL } },
      select: { id: true, level: true },
    }),
    db.classSubject.findMany({
      where: { isActive: true },
      select: { classId: true, subjectId: true },
    }),
  ]);
  const subjectByCode = new Map(subjects.map((row) => [row.code, row]));
  const classByLevel = new Map(classes.map((row) => [row.level, row]));
  const ownerCache = new Map<string, string>();
  async function ownerOf(classId: string) {
    const cached = ownerCache.get(classId);
    if (cached) return cached;
    const owner = await curriculumOwnerClassId(classId);
    ownerCache.set(classId, owner);
    return owner;
  }

  const targets = new Set<string>(); // `${typeKey}|${classId}|${subjectId}`
  const missingSubjects = new Set<string>();
  for (const entry of map) {
    const keys = seed.subjects[entry.subjectId] ?? [];
    if (keys.length === 0) continue;
    const subject = entry.appSubject
      ? subjectByCode.get(entry.appSubject)
      : undefined;
    if (!subject) {
      missingSubjects.add(entry.subjectId);
      continue;
    }
    for (const level of entry.levels) {
      const klass = classByLevel.get(level);
      if (!klass) continue;
      const owner = await ownerOf(klass.id);
      for (const key of keys) {
        targets.add(`${key}|${owner}|${subject.id}`);
      }
    }
  }

  // Generic homes so every 6–12 pair can always author an MCQ and a CQ.
  const linksByOwner = new Map<string, { classId: string; subjectId: string }[]>();
  for (const link of links) {
    const owner = await ownerOf(link.classId);
    const bucket = linksByOwner.get(owner) ?? [];
    bucket.push({ classId: owner, subjectId: link.subjectId });
    linksByOwner.set(owner, bucket);
  }
  for (const klass of classes) {
    const owner = await ownerOf(klass.id);
    for (const link of linksByOwner.get(owner) ?? []) {
      for (const key of GENERIC_KEYS) {
        targets.add(`${key}|${link.classId}|${link.subjectId}`);
      }
    }
  }
  if (missingSubjects.size > 0) {
    console.log(
      `Subjects without an app match (skipped): ${[...missingSubjects].join(", ")}`,
    );
  }

  const existingTargets = await db.primarySectionTypeTarget.findMany({
    select: { sectionTypeId: true, classId: true, subjectId: true },
  });
  const targetSet = new Set(
    existingTargets.map(
      (row) => `${row.sectionTypeId}|${row.classId}|${row.subjectId}`,
    ),
  );

  const pendingTargets: {
    sectionTypeId: string;
    classId: string;
    subjectId: string;
  }[] = [];
  for (const entry of targets) {
    const [key, classId, subjectId] = entry.split("|");
    const type = registry.get(key);
    if (!type) continue;
    if (targetSet.has(`${type.id}|${classId}|${subjectId}`)) continue;
    // The seed can only add what the registry actually holds.
    pendingTargets.push({ sectionTypeId: type.id, classId, subjectId });
  }
  if (apply) {
    for (let start = 0; start < pendingTargets.length; start += 2000) {
      await db.primarySectionTypeTarget.createMany({
        data: pendingTargets.slice(start, start + 2000),
        skipDuplicates: true,
      });
    }
  }
  console.log(
    `Targets: ${pendingTargets.length} ${apply ? "added" : "to add"} · ${existingTargets.length} already present`,
  );

  // --- Backfill --------------------------------------------------------------
  const types = [...registry.values()];
  const targetLookup = new Map<string, Set<string>>();
  const keyById = new Map<string, string>();
  for (const type of types) {
    targetLookup.set(type.key, new Set());
    keyById.set(type.id, type.key);
  }
  for (const row of existingTargets) {
    const key = keyById.get(row.sectionTypeId);
    if (key) targetLookup.get(key)!.add(pairKey(row.classId, row.subjectId));
  }
  for (const entry of targets) {
    const [key, classId, subjectId] = entry.split("|");
    targetLookup.get(key)?.add(pairKey(classId, subjectId));
  }

  const allowedByPair = new Map<string, typeof types>();
  for (const type of types) {
    for (const pair of targetLookup.get(type.key) ?? []) {
      const bucket = allowedByPair.get(pair) ?? [];
      bucket.push(type);
      allowedByPair.set(pair, bucket);
    }
  }

  const labelToKey = new Map<string, string>();
  for (const type of seed.types) {
    for (const label of type.sourceLabels) labelToKey.set(label, type.key);
    labelToKey.set(type.labelBn, type.key);
  }

  const classSubjects = await db.classSubject.findMany({
    select: { id: true, classId: true, subjectId: true },
  });
  const pairByLink = new Map<string, string>();
  for (const link of classSubjects) {
    pairByLink.set(link.id, pairKey(await ownerOf(link.classId), link.subjectId));
  }

  const groups = await db.question.groupBy({
    by: ["classSubjectId", "type", "sourceType"],
    where: { questionTypeKey: null, type: { in: ["MCQ", "CQ"] } },
    _count: { _all: true },
  });

  function choose(
    pair: string | undefined,
    questionType: "MCQ" | "CQ",
    sourceType: string | null,
  ): string | null {
    const allowed = pair ? allowedByPair.get(pair) ?? [] : [];
    const labelKey = sourceType ? labelToKey.get(sourceType) : undefined;
    if (labelKey) {
      const match = allowed.find(
        (type) => type.key === labelKey && storageType(type.shape) === questionType,
      );
      if (match) return match.key;
    }
    const ordered = [...allowed].sort((a, b) => a.order - b.order);
    const fallback =
      questionType === "MCQ"
        ? ordered.find((type) => type.shape === "MCQ")
        : ordered.find((type) => type.shape === "PARTS") ??
          ordered.find((type) => type.shape !== "MCQ");
    return fallback?.key ?? null;
  }

  const updates = new Map<string, number>(); // `${classSubjectId}|${key}`
  const leftovers = new Map<string, number>(); // `${pairOrUnknown}|${type}`
  let linked = 0;
  let skipped = 0;
  for (const group of groups) {
    const count = group._count._all;
    const questionType = group.type as "MCQ" | "CQ";
    const pair = pairByLink.get(group.classSubjectId);
    const chosen = choose(pair, questionType, group.sourceType);
    if (!chosen) {
      skipped += count;
      const label = pair ?? `unknown ${group.classSubjectId}`;
      const key = `${label}|${questionType}|${group.sourceType ?? "∅"}`;
      leftovers.set(key, (leftovers.get(key) ?? 0) + count);
      continue;
    }
    linked += count;
    const key = `${group.classSubjectId}|${chosen}`;
    updates.set(key, (updates.get(key) ?? 0) + count);
    if (apply) {
      await db.question.updateMany({
        where: {
          questionTypeKey: null,
          type: questionType,
          classSubjectId: group.classSubjectId,
          sourceType: group.sourceType,
        },
        data: { questionTypeKey: chosen },
      });
    }
  }

  console.log(
    `\nBackfill: ${linked} question(s) ${apply ? "linked" : "to link"} · ${skipped} left unlinked`,
  );
  const byType = new Map<string, number>();
  for (const [key, count] of updates) {
    const typeKey = key.split("|")[1];
    byType.set(typeKey, (byType.get(typeKey) ?? 0) + count);
  }
  for (const [key, count] of [...byType.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${key}: ${count}`);
  }
  for (const [key, count] of [...leftovers.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)) {
    console.log(`  unlinked ${key}: ${count}`);
  }
  if (!apply) console.log("\nDry run: pass --apply to write these changes.");
}

main()
  .catch((error) => {
    console.error("ERR", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
