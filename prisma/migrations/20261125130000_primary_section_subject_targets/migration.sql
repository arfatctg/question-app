-- A section type is now offered per class *and* subject, not per class alone.
-- CreateTable
CREATE TABLE "primary_section_type_targets" (
    "sectionTypeId" TEXT NOT NULL,
    "classId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,

    CONSTRAINT "primary_section_type_targets_pkey" PRIMARY KEY ("sectionTypeId","classId","subjectId")
);

-- CreateIndex
CREATE INDEX "primary_section_type_targets_classId_subjectId_idx" ON "primary_section_type_targets"("classId", "subjectId");

-- AddForeignKey
ALTER TABLE "primary_section_type_targets" ADD CONSTRAINT "primary_section_type_targets_sectionTypeId_fkey" FOREIGN KEY ("sectionTypeId") REFERENCES "primary_section_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "primary_section_type_targets" ADD CONSTRAINT "primary_section_type_targets_classId_fkey" FOREIGN KEY ("classId") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "primary_section_type_targets" ADD CONSTRAINT "primary_section_type_targets_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing types were mapped to every primary class; keep them on the Bangla
-- subject of each of those classes. Admins can map other subjects afterwards.
INSERT INTO "primary_section_type_targets" ("sectionTypeId", "classId", "subjectId")
SELECT mapping."sectionTypeId", mapping."classId", link."subjectId"
FROM "primary_section_type_classes" AS mapping
JOIN "class_subjects" AS link ON link."classId" = mapping."classId"
JOIN "subjects" AS subject ON subject."id" = link."subjectId"
WHERE subject."code" = 'bangla'
ON CONFLICT DO NOTHING;

-- DropTable
DROP TABLE "primary_section_type_classes";
