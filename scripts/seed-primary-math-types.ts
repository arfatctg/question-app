import "dotenv/config";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const NEW_TYPES = [
  {
    key: "fill_blank_box",
    label: "Fill in the blank box",
    labelBn: "খালিঘর পূরণ কর",
    instruction: "Fill in the empty boxes:",
    instructionBn: "খালিঘর পূরণ করঃ",
    shape: "PAIR",
    perItemMarks: 2,
    defaultChoose: 5,
    order: 42,
  },
  {
    key: "add_subtract",
    label: "Addition & Subtraction",
    labelBn: "যোগ ও বিয়োগ",
    instruction: "Add and subtract:",
    instructionBn: "যোগ ও বিয়োগ করঃ",
    shape: "PAIR",
    perItemMarks: 2,
    defaultChoose: 5,
    order: 43,
  },
];

const LINK_TO_CLASS2_MATH_KEYS = [
  "fill_blank_box",
  "add_subtract",
  "addition",
  "subtraction",
  "fill_blank_numbers",
  "fill_blank",
  "numbers_to_words",
  "numbers_in_figures",
  "order_numbers",
  "draw_shapes",
];

async function main() {
  const typeIds = new Map<string, string>();

  for (const def of NEW_TYPES) {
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

  // Link the two new types to all Primary (Play–5) Mathematics class-subjects
  let linkedPrimary = 0;
  for (const key of ["fill_blank_box", "add_subtract"]) {
    const id = typeIds.get(key)!;
    const count = await prisma.$executeRawUnsafe(
      `INSERT INTO "primary_section_type_targets" ("sectionTypeId", "classId", "subjectId", "isDefault")
       SELECT $1, cs."classId", cs."subjectId", false
       FROM "class_subjects" cs
       JOIN "classes" c ON c.id = cs."classId"
       JOIN "subjects" s ON s.id = cs."subjectId"
       WHERE c.level <= 5 AND (s.name ILIKE '%math%' OR s."nameBn" LIKE '%গণিত%')
       ON CONFLICT ("sectionTypeId", "classId", "subjectId") DO NOTHING`,
      id,
    );
    linkedPrimary += Number(count);
  }

  // Also ensure Class 2 Mathematics has the standard primary math types linked
  const linkedClass2 = await prisma.$executeRawUnsafe(
    `INSERT INTO "primary_section_type_targets" ("sectionTypeId", "classId", "subjectId", "isDefault")
     SELECT st.id, cs."classId", cs."subjectId", false
     FROM "primary_section_types" st
     CROSS JOIN "class_subjects" cs
     JOIN "classes" c ON c.id = cs."classId"
     JOIN "subjects" s ON s.id = cs."subjectId"
     WHERE st.key = ANY($1::text[])
       AND c.level = 2
       AND (s.name ILIKE '%math%' OR s."nameBn" LIKE '%গণিত%')
     ON CONFLICT ("sectionTypeId", "classId", "subjectId") DO NOTHING`,
    LINK_TO_CLASS2_MATH_KEYS,
  );

  console.log(
    `Seeded fill_blank_box & add_subtract; linked ${linkedPrimary} Play–5 Math targets and ${linkedClass2} Class 2 Math targets.`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
