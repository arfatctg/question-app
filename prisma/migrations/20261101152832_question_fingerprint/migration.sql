-- AlterTable
ALTER TABLE "questions" ADD COLUMN     "fingerprint" TEXT;

-- CreateIndex
CREATE INDEX "questions_classSubjectId_type_fingerprint_idx" ON "questions"("classSubjectId", "type", "fingerprint");
