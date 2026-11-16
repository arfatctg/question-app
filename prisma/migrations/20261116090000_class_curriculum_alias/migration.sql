-- A class may read another class's subjects, chapters, lessons and questions.
ALTER TABLE "classes" ADD COLUMN "curriculumClassId" TEXT;

CREATE INDEX "classes_curriculumClassId_idx" ON "classes"("curriculumClassId");

ALTER TABLE "classes" ADD CONSTRAINT "classes_curriculumClassId_fkey" FOREIGN KEY ("curriculumClassId") REFERENCES "classes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
