-- AlterTable
ALTER TABLE "questions" ADD COLUMN "sourceType" TEXT;

-- CreateIndex
CREATE INDEX "questions_sourceType_idx" ON "questions"("sourceType");
