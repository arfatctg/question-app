import "dotenv/config";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const existing = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT id FROM "primary_section_types" WHERE key = 'mcq_stimulus' LIMIT 1`,
  );

  let sectionTypeId: string;
  if (existing.length > 0) {
    sectionTypeId = existing[0].id;
    await prisma.$executeRawUnsafe(
      `UPDATE "primary_section_types"
       SET label = $1,
           "labelBn" = $2,
           instruction = $3,
           "instructionBn" = $4,
           shape = 'MCQ_STIMULUS'::"PrimarySectionShape",
           "perItemMarks" = 1,
           "defaultChoose" = 2,
           "isActive" = true,
           "updatedAt" = NOW()
       WHERE id = $5`,
      "Multiple Choice (Stimulus)",
      "বহুনির্বাচনী (উদ্দীপক)",
      "Read the stem and answer the following questions:",
      "নিচের অংশটুকু পড়ো এবং প্রশ্নগুলোর উত্তর দাও:",
      sectionTypeId,
    );
  } else {
    sectionTypeId = randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO "primary_section_types" (
         id, key, label, "labelBn", instruction, "instructionBn",
         shape, "perItemMarks", "defaultChoose", "order", "isActive", "createdAt", "updatedAt"
       ) VALUES (
         $1, 'mcq_stimulus', $2, $3, $4, $5,
         'MCQ_STIMULUS'::"PrimarySectionShape", 1, 2, 15, true, NOW(), NOW()
       )`,
      sectionTypeId,
      "Multiple Choice (Stimulus)",
      "বহুনির্বাচনী (উদ্দীপক)",
      "Read the stem and answer the following questions:",
      "নিচের অংশটুকু পড়ো এবং প্রশ্নগুলোর উত্তর দাও:",
    );
  }

  const inserted = await prisma.$executeRawUnsafe(
    `INSERT INTO "primary_section_type_targets" ("sectionTypeId", "classId", "subjectId", "isDefault")
     SELECT $1, t."classId", t."subjectId", false
     FROM "primary_section_type_targets" t
     JOIN "primary_section_types" st ON st.id = t."sectionTypeId"
     JOIN "classes" c ON c.id = t."classId"
     WHERE st.key IN ('mcq', 'bohunirbachoni') AND c.level >= 6 AND c.level <= 12
     ON CONFLICT ("sectionTypeId", "classId", "subjectId") DO NOTHING`,
    sectionTypeId,
  );

  console.log(
    `Seeded mcq_stimulus (${sectionTypeId}); linked ${inserted} Class 6-12 targets.`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
