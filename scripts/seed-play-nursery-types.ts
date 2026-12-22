import "dotenv/config";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const PLAY_NURSERY_TYPES = [
  {
    key: "writing_grid",
    label: "Write in boxes",
    labelBn: "ঘরে লিখ",
    instruction: "Write in the boxes below:",
    instructionBn: "নিচের ঘরগুলোতে লিখ:",
    shape: "TOPIC",
    perItemMarks: 10,
    defaultChoose: 1,
    order: 50,
    subjects: ["bangla", "english", "math"],
  },
  {
    key: "fill_gap_grid",
    label: "Fill in the gaps (Grid)",
    labelBn: "খালিঘর পূরণ কর (ছক)",
    instruction: "Fill in the gaps:",
    instructionBn: "খালিঘর পূরণ কর:",
    shape: "TOPIC",
    perItemMarks: 10,
    defaultChoose: 1,
    order: 51,
    subjects: ["bangla", "english", "math"],
  },
  {
    key: "rearrange_grid",
    label: "Rearrange & write",
    labelBn: "এলোমেলো সাজিয়ে লিখ",
    instruction: "Rearrange and write in order:",
    instructionBn: "এলোমেলো সাজিয়ে লিখ:",
    shape: "TOPIC",
    perItemMarks: 10,
    defaultChoose: 1,
    order: 52,
    subjects: ["bangla", "english", "math"],
  },
  {
    key: "line_matching",
    label: "Draw lines to match",
    labelBn: "দাগ টেনে মিল কর",
    instruction: "Match left and right:",
    instructionBn: "দাগ টেনে মিল কর:",
    shape: "MATCHING",
    perItemMarks: 2,
    defaultChoose: 5,
    order: 53,
    subjects: ["bangla", "english", "math"],
  },
  {
    key: "oral_reading",
    label: "Read aloud / Say",
    labelBn: "মুখে বলো",
    instruction: "Read aloud / Say the following:",
    instructionBn: "নিচেরগুলো মুখে বলো:",
    shape: "TOPIC",
    perItemMarks: 10,
    defaultChoose: 1,
    order: 54,
    subjects: ["bangla", "english", "math"],
  },
  {
    key: "oral_naming",
    label: "Say names (Oral)",
    labelBn: "নাম বলো (মৌখিক)",
    instruction: "Say the names:",
    instructionBn: "নামগুলো মুখে বলো:",
    shape: "TOPIC",
    perItemMarks: 5,
    defaultChoose: 1,
    order: 55,
    subjects: ["bangla", "english"],
  },
  {
    key: "rhyme_oral",
    label: "Say the rhyme",
    labelBn: "ছড়া বলো",
    instruction: "Say the rhyme:",
    instructionBn: "ছড়া বলো:",
    shape: "TOPIC",
    perItemMarks: 10,
    defaultChoose: 1,
    order: 56,
    subjects: ["bangla", "english"],
  },
  {
    key: "oral_qa",
    label: "Oral / Short Q&A",
    labelBn: "প্রশ্নের উত্তর বলো",
    instruction: "Answer the following questions:",
    instructionBn: "নিচের প্রশ্নগুলোর উত্তর বলো:",
    shape: "PAIR",
    perItemMarks: 2,
    defaultChoose: 5,
    order: 57,
    subjects: ["bangla", "english", "math"],
  },
] as const;

function subjectMatches(name: string, nameBn: string | null, bucket: string) {
  const n = name.toLowerCase();
  const bn = nameBn ?? "";
  if (bucket === "bangla") return n.includes("bangla") || n.includes("bengali") || bn.includes("বাংলা");
  if (bucket === "english") return n.includes("english") || bn.includes("ইংরেজি");
  if (bucket === "math") return n.includes("math") || bn.includes("গণিত");
  return false;
}

async function main() {
  const typeIds = new Map<string, string>();

  for (const def of PLAY_NURSERY_TYPES) {
    const existing = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM "primary_section_types" WHERE key = $1 LIMIT 1`,
      def.key,
    );
    let id: string;
    if (existing.length > 0) {
      id = existing[0].id;
      await prisma.$executeRawUnsafe(
        `UPDATE "primary_section_types"
         SET label = $1, "labelBn" = $2, instruction = $3, "instructionBn" = $4,
             shape = $5::"PrimarySectionShape", "perItemMarks" = $6, "defaultChoose" = $7,
             "isActive" = true, "updatedAt" = NOW()
         WHERE id = $8`,
        def.label,
        def.labelBn,
        def.instruction,
        def.instructionBn,
        def.shape,
        def.perItemMarks,
        def.defaultChoose,
        id,
      );
    } else {
      id = randomUUID();
      await prisma.$executeRawUnsafe(
        `INSERT INTO "primary_section_types" (
           id, key, label, "labelBn", instruction, "instructionBn",
           shape, "perItemMarks", "defaultChoose", "order", "isActive", "createdAt", "updatedAt"
         ) VALUES (
           $1, $2, $3, $4, $5, $6,
           $7::"PrimarySectionShape", $8, $9, $10, true, NOW(), NOW()
         )`,
        id,
        def.key,
        def.label,
        def.labelBn,
        def.instruction,
        def.instructionBn,
        def.shape,
        def.perItemMarks,
        def.defaultChoose,
        def.order,
      );
    }
    typeIds.set(def.key, id);
  }

  // Load Play & Nursery (level <= 0) class_subjects
  const rows = await prisma.$queryRawUnsafe<
    Array<{ classId: string; subjectId: string; name: string; nameBn: string | null }>
  >(
    `SELECT cs."classId", cs."subjectId", s.name, s."nameBn"
     FROM "class_subjects" cs
     JOIN "classes" c ON c.id = cs."classId"
     JOIN "subjects" s ON s.id = cs."subjectId"
     WHERE c.level <= 0`,
  );

  let linked = 0;
  for (const def of PLAY_NURSERY_TYPES) {
    const id = typeIds.get(def.key)!;
    for (const row of rows) {
      if (def.subjects.some((b) => subjectMatches(row.name, row.nameBn, b))) {
        const count = await prisma.$executeRawUnsafe(
          `INSERT INTO "primary_section_type_targets" ("sectionTypeId", "classId", "subjectId", "isDefault")
           VALUES ($1, $2, $3, false)
           ON CONFLICT ("sectionTypeId", "classId", "subjectId") DO NOTHING`,
          id,
          row.classId,
          row.subjectId,
        );
        linked += Number(count);
      }
    }
  }

  // Also link standard math types (draw_shapes, addition, subtraction, numbers_to_words, numbers_in_figures) to Play/Nursery Math
  const mathTypes = ["draw_shapes", "addition", "subtraction", "numbers_to_words", "numbers_in_figures"];
  for (const row of rows) {
    if (!subjectMatches(row.name, row.nameBn, "math")) continue;
    const count = await prisma.$executeRawUnsafe(
      `INSERT INTO "primary_section_type_targets" ("sectionTypeId", "classId", "subjectId", "isDefault")
       SELECT st.id, $1, $2, false
       FROM "primary_section_types" st
       WHERE st.key = ANY($3::text[])
       ON CONFLICT ("sectionTypeId", "classId", "subjectId") DO NOTHING`,
      row.classId,
      row.subjectId,
      mathTypes,
    );
    linked += Number(count);
  }

  console.log(
    `Seeded ${PLAY_NURSERY_TYPES.length} Play/Nursery worksheet types; linked ${linked} Play & Nursery targets.`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
