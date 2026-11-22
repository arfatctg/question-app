-- Questions scanned straight into a paper can stay out of the library.
ALTER TABLE "questions" ADD COLUMN "unlisted" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "questions_institutionId_unlisted_idx" ON "questions"("institutionId", "unlisted");

-- AI generation is metered per source, not as one shared question pool.
ALTER TABLE "ai_generation_grants"
  ADD COLUMN "curriculumEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "curriculumQuestionsLimit" INTEGER NOT NULL DEFAULT 100,
  ADD COLUMN "booksEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "booksQuestionsLimit" INTEGER NOT NULL DEFAULT 100;

UPDATE "ai_generation_grants"
SET "curriculumQuestionsLimit" = "questionsLimit",
    "booksQuestionsLimit" = "questionsLimit";

ALTER TABLE "ai_generation_grants" DROP COLUMN "questionsLimit";
