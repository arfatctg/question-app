-- AlterTable
ALTER TABLE "exam_slots" ADD COLUMN     "targetCount" INTEGER,
ADD COLUMN     "targetMarks" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "exams" ADD COLUMN     "assigneeId" TEXT,
ADD COLUMN     "statusOverride" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "exams_institutionId_assigneeId_idx" ON "exams"("institutionId", "assigneeId");

-- AddForeignKey
ALTER TABLE "exams" ADD CONSTRAINT "exams_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
