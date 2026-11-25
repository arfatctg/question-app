-- AlterEnum
ALTER TYPE "PaperType" ADD VALUE 'MIXED';

-- AlterEnum
ALTER TYPE "QuestionType" ADD VALUE 'GROUP';

-- AlterTable
ALTER TABLE "questions" ADD COLUMN     "groupKind" TEXT;

-- CreateIndex
CREATE INDEX "questions_classSubjectId_groupKind_idx" ON "questions"("classSubjectId", "groupKind");
