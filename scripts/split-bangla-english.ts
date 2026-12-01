/**
 * Splits the merged Bangla and English subjects for classes 6–9 into 1st and
 * 2nd paper subjects, moves the existing chapters and questions into them, and
 * disables the merged links.
 *
 * How a chapter is assigned: `scripts/bangla-english-chapters.json` records the
 * paper for every chapter title the medhabi import created (the two papers'
 * chapter sets do not overlap). Legacy chapters the file does not know fall
 * back to the 1st paper and are listed in the report.
 *
 * Class 10 shares class 9's curriculum (reads resolve to class 9's links), so
 * its merged links are disabled too and its own chapters and questions move
 * onto class 9's paper links.
 *
 * Papers, exam slots and teaching assignments cannot be split per question, so
 * they move to the 1st paper of the same class.
 *
 * The script is idempotent: re-running it only finds work if content was added
 * to a merged link again.
 *
 * Dry run by default:
 *   npx tsx scripts/split-bangla-english.ts
 * Apply:
 *   npx tsx scripts/split-bangla-english.ts --apply
 */

import { existsSync, readFileSync } from "node:fs";
import { Prisma, PrismaClient } from "@prisma/client";
import { curriculumOwnerClassId } from "../src/lib/taxonomy-alias";
import {
  buildChapterPaperMap,
  chapterKey,
  paperForChapter,
  type PaperCode,
} from "../src/lib/subject-split";

if (existsSync(".env")) process.loadEnvFile(".env");

const db = new PrismaClient();
const apply = process.argv.includes("--apply");

const MAP_PATH = "scripts/bangla-english-chapters.json";
const LEVELS = [6, 7, 8, 9, 10];
const OLD_CODES = ["bangla", "english"] as const;

const PAPER_SUBJECTS: { code: PaperCode; name: string; nameBn: string }[] = [
  { code: "bangla_1st", name: "Bangla 1st Paper", nameBn: "বাংলা ১ম পত্র" },
  { code: "bangla_2nd", name: "Bangla 2nd Paper", nameBn: "বাংলা ২য় পত্র" },
  { code: "english_1st", name: "English 1st Paper", nameBn: "ইংরেজি ১ম পত্র" },
  { code: "english_2nd", name: "English 2nd Paper", nameBn: "ইংরেজি ২য় পত্র" },
];

const FIRST_PAPER: Record<string, PaperCode> = {
  bangla: "bangla_1st",
  english: "english_1st",
};

type ChapterPlan = {
  chapterId: string;
  title: string;
  questions: number;
  destKey: string;
  destCode: PaperCode;
};

type LinkPlan = {
  linkId: string;
  classId: string;
  subjectId: string;
  level: number;
  code: string;
  ownerId: string;
  chapters: ChapterPlan[];
  chapterless: number;
  questions: number;
};

function destKey(ownerId: string, code: PaperCode) {
  return `${ownerId}:${code}`;
}

function num(value: number) {
  return value.toLocaleString("en-US");
}

/**
 * Numbers a link's rows 1..N. Two phases, because (classSubjectId, order) is
 * unique and any single-pass renumber would collide with the rows it has not
 * rewritten yet.
 */
async function renumber(linkId: string, table: "chapters" | "books") {
  if (table === "chapters") {
    await db.$executeRaw`UPDATE chapters SET "order" = "order" + 1000000000 WHERE "classSubjectId" = ${linkId}`;
    await db.$executeRaw`
      UPDATE chapters ch SET "order" = x.new_order
      FROM (
        SELECT id, row_number() OVER (ORDER BY "order", "createdAt", id) AS new_order
        FROM chapters WHERE "classSubjectId" = ${linkId}
      ) x
      WHERE ch.id = x.id`;
    return;
  }
  await db.$executeRaw`UPDATE books SET "order" = "order" + 1000000000 WHERE "classSubjectId" = ${linkId}`;
  await db.$executeRaw`
    UPDATE books b SET "order" = x.new_order
    FROM (
      SELECT id, row_number() OVER (ORDER BY "order", "createdAt", id) AS new_order
      FROM books WHERE "classSubjectId" = ${linkId}
    ) x
    WHERE b.id = x.id`;
}

async function main() {
  const raw = JSON.parse(readFileSync(MAP_PATH, "utf8")) as {
    chapters: Record<string, PaperCode>;
  };
  const map = buildChapterPaperMap(raw.chapters);

  const classes = await db.class.findMany({
    where: { level: { in: LEVELS } },
    select: { id: true, level: true, curriculumClassId: true },
    orderBy: { level: "asc" },
  });
  if (classes.length === 0) throw new Error("No classes 6–10 found.");

  const oldSubjects = await db.subject.findMany({
    where: { code: { in: [...OLD_CODES] } },
    select: { id: true, code: true },
  });
  const oldSubjectById = new Map(oldSubjects.map((row) => [row.id, row.code]));

  const oldLinks = await db.classSubject.findMany({
    where: {
      classId: { in: classes.map((row) => row.id) },
      subjectId: { in: oldSubjects.map((row) => row.id) },
    },
    select: { id: true, classId: true, subjectId: true, isActive: true },
    orderBy: { class: { level: "asc" } },
  });

  const classById = new Map(classes.map((row) => [row.id, row]));
  const plans: LinkPlan[] = [];
  const unknown: { level: number; code: string; title: string; questions: number }[] = [];

  for (const link of oldLinks) {
    const classroom = classById.get(link.classId);
    const code = oldSubjectById.get(link.subjectId);
    if (!classroom || !code) continue;
    const ownerId = await curriculumOwnerClassId(link.classId);

    const chapters = await db.chapter.findMany({
      where: { classSubjectId: link.id },
      select: {
        id: true,
        title: true,
        _count: { select: { questions: true } },
      },
      orderBy: { order: "asc" },
    });

    const plan: LinkPlan = {
      linkId: link.id,
      classId: link.classId,
      subjectId: link.subjectId,
      level: classroom.level,
      code,
      ownerId,
      chapters: [],
      chapterless: await db.question.count({
        where: { classSubjectId: link.id, chapterId: null },
      }),
      questions: await db.question.count({ where: { classSubjectId: link.id } }),
    };

    for (const chapter of chapters) {
      const paper = paperForChapter(code, chapter.title, map);
      if (!map[chapterKey(code, chapter.title)]) {
        unknown.push({
          level: classroom.level,
          code,
          title: chapter.title,
          questions: chapter._count.questions,
        });
      }
      plan.chapters.push({
        chapterId: chapter.id,
        title: chapter.title,
        questions: chapter._count.questions,
        destKey: destKey(ownerId, paper),
        destCode: paper,
      });
    }
    plans.push(plan);
  }

  const destCodeByKey = new Map<string, PaperCode>();
  for (const plan of plans) {
    for (const chapter of plan.chapters) {
      destCodeByKey.set(chapter.destKey, chapter.destCode);
    }
  }

  console.log(`${apply ? "APPLY" : "DRY RUN"} · ${MAP_PATH}`);
  console.log(`\nSubjects to ensure: ${PAPER_SUBJECTS.map((s) => s.code).join(", ")}`);
  console.log(`Links to ensure for classes ${LEVELS.join(", ")}`);

  console.log("\nWhere the chapters go");
  const levels = Array.from(new Set(plans.map((plan) => plan.level))).sort((a, b) => a - b);
  for (const level of levels) {
    const tally = new Map<string, { chapters: number; questions: number }>();
    const add = (key: string, chapters: number, questions: number) => {
      const row = tally.get(key) ?? { chapters: 0, questions: 0 };
      row.chapters += chapters;
      row.questions += questions;
      tally.set(key, row);
    };

    for (const plan of plans.filter((row) => row.level === level)) {
      for (const chapter of plan.chapters) add(chapter.destKey, 1, chapter.questions);
      add(destKey(plan.ownerId, FIRST_PAPER[plan.code]), 0, plan.chapterless);
    }

    for (const plan of plans.filter((row) => row.level === level)) {
      const firstCode = FIRST_PAPER[plan.code];
      const secondCode: PaperCode =
        firstCode === "bangla_1st" ? "bangla_2nd" : "english_2nd";
      const a = tally.get(destKey(plan.ownerId, firstCode)) ?? {
        chapters: 0,
        questions: 0,
      };
      const b = tally.get(destKey(plan.ownerId, secondCode)) ?? {
        chapters: 0,
        questions: 0,
      };
      console.log(
        `  class ${level} ${plan.code.padEnd(7)} ${firstCode}  ` +
          `chapters ${num(a.chapters)}, questions ${num(a.questions)}` +
          `   ${secondCode}  chapters ${num(b.chapters)}, questions ${num(b.questions)}`,
      );
    }
  }

  if (unknown.length > 0) {
    console.log(`\nChapters with no medhabi title (kept on the 1st paper): ${unknown.length}`);
    for (const row of unknown) {
      console.log(`  class ${row.level} ${row.code} · ${row.title} (${row.questions})`);
    }
  }

  const oldSubjectIds = oldSubjects.map((row) => row.id);
  const papers = await db.paper.count({
    where: { subjectId: { in: oldSubjectIds }, class: { level: { in: LEVELS } } },
  });
  const slots = await db.examSlot.count({
    where: { subjectId: { in: oldSubjectIds }, class: { level: { in: LEVELS } } },
  });
  const assignments = await db.teachingAssignment.count({
    where: { subjectId: { in: oldSubjectIds }, class: { level: { in: LEVELS } } },
  });
  const books = await db.book.findMany({
    where: { classSubjectId: { in: oldLinks.map((row) => row.id) } },
    select: { id: true, title: true, classSubjectId: true, order: true },
  });
  const targets = await db.primarySectionTypeTarget.count({
    where: {
      subjectId: { in: oldSubjectIds },
      class: { level: { in: LEVELS } },
    },
  });

  console.log(
    `\nAlso moving to the 1st paper: ${papers} paper(s), ${slots} exam slot(s), ` +
      `${assignments} teaching assignment(s), ${books.length} book(s)`,
  );
  for (const book of books) {
    const plan = plans.find((row) => row.linkId === book.classSubjectId);
    console.log(
      `  book ${book.title} → class ${plan?.level ?? "?"} ${FIRST_PAPER[plan?.code ?? "bangla"]}`,
    );
  }
  console.log(
    `Section-type targets on the merged subjects (levels 6–9): ${targets} — removed`,
  );
  console.log(
    `Links to disable: ${oldLinks.length} (${oldLinks.map((row) => `${classById.get(row.classId)?.level}:${oldSubjectById.get(row.subjectId)}`).join(", ")})`,
  );

  if (!apply) {
    console.log("\nNothing written. Run again with --apply to make these changes.");
    return;
  }

  // 1. Subjects and links.
  const subjectIdByCode = new Map<PaperCode, string>();
  const createdSubjects: string[] = [];
  for (const subject of PAPER_SUBJECTS) {
    const existing = await db.subject.findUnique({
      where: { code: subject.code },
      select: { id: true },
    });
    if (existing) {
      subjectIdByCode.set(subject.code, existing.id);
      continue;
    }
    const created = await db.subject.create({
      data: { code: subject.code, name: subject.name, nameBn: subject.nameBn },
      select: { id: true },
    });
    subjectIdByCode.set(subject.code, created.id);
    createdSubjects.push(subject.code);
  }

  const linkIdByKey = new Map<string, string>();
  let createdLinks = 0;
  for (const classroom of classes) {
    for (const subject of PAPER_SUBJECTS) {
      const subjectId = subjectIdByCode.get(subject.code)!;
      const existing = await db.classSubject.findUnique({
        where: { classId_subjectId: { classId: classroom.id, subjectId } },
        select: { id: true },
      });
      if (existing) {
        linkIdByKey.set(destKey(classroom.id, subject.code), existing.id);
        continue;
      }
      const created = await db.classSubject.create({
        data: { classId: classroom.id, subjectId },
        select: { id: true },
      });
      linkIdByKey.set(destKey(classroom.id, subject.code), created.id);
      createdLinks += 1;
    }
  }

  // 2. Chapters, then the questions on them. Class 9 and its alias class 10
  //    send chapters to the same link, so each source link moves in its own
  //    order band: (classSubjectId, order) stays unique the whole way, and the
  //    bands keep class 9's chapters ahead of class 10's.
  const moveGroups: { key: string; ids: string[]; band: number }[] = [];
  let band = 0;
  for (const plan of plans) {
    const byDest = new Map<string, string[]>();
    for (const chapter of plan.chapters) {
      const ids = byDest.get(chapter.destKey) ?? [];
      ids.push(chapter.chapterId);
      byDest.set(chapter.destKey, ids);
    }
    for (const [key, ids] of byDest) {
      band += 1;
      moveGroups.push({ key, ids, band });
    }
  }

  const chapterDestinations = new Set(moveGroups.map((group) => group.key));
  for (const key of chapterDestinations) {
    const linkId = linkIdByKey.get(key);
    if (!linkId) throw new Error(`Missing link for ${key}`);
    await renumber(linkId, "chapters");
  }

  let chapterCount = 0;
  let questionCount = 0;
  for (const group of moveGroups) {
    const linkId = linkIdByKey.get(group.key)!;
    await db.$executeRaw`
      UPDATE chapters
      SET "classSubjectId" = ${linkId}, "order" = "order" + ${group.band * 1000000}::int
      WHERE id IN (${Prisma.join(group.ids)})`;
    chapterCount += group.ids.length;

    const subjectId = subjectIdByCode.get(destCodeByKey.get(group.key)!)!;
    const moved = await db.question.updateMany({
      where: { chapterId: { in: group.ids } },
      data: { classSubjectId: linkId, subjectId },
    });
    questionCount += moved.count;
  }

  // 3. Questions saved without a chapter go to the 1st paper.
  for (const plan of plans) {
    if (plan.chapterless === 0) continue;
    const code = FIRST_PAPER[plan.code];
    const linkId = linkIdByKey.get(destKey(plan.ownerId, code));
    if (!linkId) throw new Error(`Missing link for ${destKey(plan.ownerId, code)}`);
    const moved = await db.question.updateMany({
      where: { classSubjectId: plan.linkId, chapterId: null },
      data: { classSubjectId: linkId, subjectId: subjectIdByCode.get(code)! },
    });
    questionCount += moved.count;
  }

  // 4. Books follow the 1st paper, with the same banding as chapters.
  const bookMoves: { bookId: string; linkId: string }[] = [];
  for (const book of books) {
    const plan = plans.find((row) => row.linkId === book.classSubjectId);
    if (!plan) continue;
    const linkId = linkIdByKey.get(destKey(plan.ownerId, FIRST_PAPER[plan.code]));
    if (!linkId) throw new Error(`Missing link for book ${book.title}`);
    bookMoves.push({ bookId: book.id, linkId });
  }
  const bookDestinations = new Set(bookMoves.map((move) => move.linkId));
  for (const linkId of bookDestinations) await renumber(linkId, "books");
  let bookBand = 0;
  for (const move of bookMoves) {
    bookBand += 1;
    await db.$executeRaw`
      UPDATE books
      SET "classSubjectId" = ${move.linkId}, "order" = "order" + ${bookBand * 1000000}::int
      WHERE id = ${move.bookId}`;
  }

  // 5. Papers, exam slots and teaching assignments.
  for (const plan of plans) {
    const subjectId = subjectIdByCode.get(FIRST_PAPER[plan.code])!;
    const where = { subjectId: plan.subjectId, classId: plan.classId };
    await db.paper.updateMany({ where, data: { subjectId } });
    await db.examSlot.updateMany({ where, data: { subjectId } });
    await db.teachingAssignment.updateMany({ where, data: { subjectId } });
  }

  // 6. Stale section-type targets on the merged subjects.
  await db.primarySectionTypeTarget.deleteMany({
    where: {
      subjectId: { in: oldSubjectIds },
      class: { level: { in: [6, 7, 8, 9] } },
    },
  });

  // 7. Collapse the bands back to 1..N, then disable the merged links.
  for (const key of chapterDestinations) {
    const linkId = linkIdByKey.get(key);
    if (!linkId) throw new Error(`Missing link for ${key}`);
    await renumber(linkId, "chapters");
  }
  for (const linkId of bookDestinations) await renumber(linkId, "books");

  const disabled = await db.classSubject.updateMany({
    where: { id: { in: oldLinks.map((row) => row.id) } },
    data: { isActive: false },
  });

  console.log(
    `\nDone. Subjects created: ${createdSubjects.join(", ") || "none"}; ` +
      `links created: ${createdLinks}; chapters moved: ${chapterCount}; ` +
      `questions moved: ${num(questionCount)}; links disabled: ${disabled.count}.`,
  );
  console.log("Next: run scripts/seed-question-types.ts --apply so the new subjects get their question types.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
