-- AlterEnum
ALTER TYPE "PrimarySectionShape" ADD VALUE 'PARTS';

-- AlterTable
ALTER TABLE "questions" ADD COLUMN "questionTypeKey" TEXT;

-- CreateIndex
CREATE INDEX "questions_classSubjectId_questionTypeKey_idx" ON "questions"("classSubjectId", "questionTypeKey");
