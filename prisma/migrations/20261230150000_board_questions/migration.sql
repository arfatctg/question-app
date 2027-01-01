-- Add structured Bangladesh Board Exam metadata to questions for fast filtering and browsing
ALTER TABLE "questions"
  ADD COLUMN IF NOT EXISTS "isBoardQuestion" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "boardName" TEXT,
  ADD COLUMN IF NOT EXISTS "boardYear" INTEGER,
  ADD COLUMN IF NOT EXISTS "examLevel" TEXT;

CREATE INDEX IF NOT EXISTS "questions_isBoardQuestion_boardName_boardYear_idx"
  ON "questions"("isBoardQuestion", "boardName", "boardYear");

CREATE INDEX IF NOT EXISTS "questions_classSubjectId_isBoardQuestion_boardYear_idx"
  ON "questions"("classSubjectId", "isBoardQuestion", "boardYear");
