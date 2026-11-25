-- CreateEnum
CREATE TYPE "PrimarySectionShape" AS ENUM ('PAIR', 'TOPIC', 'MCQ', 'MATCHING', 'TABLE');

-- CreateTable
CREATE TABLE "primary_section_types" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "labelBn" TEXT NOT NULL,
    "instruction" TEXT NOT NULL,
    "instructionBn" TEXT NOT NULL,
    "shape" "PrimarySectionShape" NOT NULL,
    "perItemMarks" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "defaultChoose" INTEGER NOT NULL DEFAULT 1,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "primary_section_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "primary_section_type_classes" (
    "sectionTypeId" TEXT NOT NULL,
    "classId" TEXT NOT NULL,

    CONSTRAINT "primary_section_type_classes_pkey" PRIMARY KEY ("sectionTypeId","classId")
);

-- CreateIndex
CREATE UNIQUE INDEX "primary_section_types_key_key" ON "primary_section_types"("key");

-- CreateIndex
CREATE INDEX "primary_section_type_classes_classId_idx" ON "primary_section_type_classes"("classId");

-- AddForeignKey
ALTER TABLE "primary_section_type_classes" ADD CONSTRAINT "primary_section_type_classes_sectionTypeId_fkey" FOREIGN KEY ("sectionTypeId") REFERENCES "primary_section_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "primary_section_type_classes" ADD CONSTRAINT "primary_section_type_classes_classId_fkey" FOREIGN KEY ("classId") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed the section kinds the paper builder already knew about, so saved
-- GROUP rows keep resolving. Their keys must never change.
INSERT INTO "primary_section_types"
    ("id", "key", "label", "labelBn", "instruction", "instructionBn", "shape", "perItemMarks", "defaultChoose", "order", "updatedAt")
VALUES
    ('pst_word_meaning', 'word_meaning', 'Word meaning', 'শব্দার্থ', 'Write the meaning of the following words:', 'নিচের শব্দগুলোর অর্থ লিখ:', 'PAIR', 1, 10, 10, CURRENT_TIMESTAMP),
    ('pst_sentence_making', 'sentence_making', 'Make sentences', 'বাক্য গঠন', 'Make sentences with the following words:', 'নিচের শব্দগুলো দিয়ে বাক্য গঠন কর:', 'PAIR', 1, 5, 20, CURRENT_TIMESTAMP),
    ('pst_conjunct', 'conjunct', 'Conjunct letters', 'যুক্তবর্ণ', 'Join the letters and write the words:', 'বর্ণগুলো যুক্ত করে শব্দ গঠন কর:', 'PAIR', 1, 5, 30, CURRENT_TIMESTAMP),
    ('pst_fill_blank', 'fill_blank', 'Fill in the blanks', 'শূন্যস্থান পূরণ', 'Fill in the blanks:', 'শূন্যস্থান পূরণ কর:', 'PAIR', 1, 10, 40, CURRENT_TIMESTAMP),
    ('pst_matching', 'matching', 'Matching', 'মিলকরণ', 'Match the left column with the right column:', 'বাম দিকের সাথে ডান দিকের শব্দ মিলাও:', 'MATCHING', 1, 5, 50, CURRENT_TIMESTAMP),
    ('pst_punctuation', 'punctuation', 'Punctuation', 'বিরাম চিহ্ন', 'Use the correct punctuation marks:', 'সঠিক বিরাম চিহ্ন বসাও:', 'PAIR', 1, 5, 60, CURRENT_TIMESTAMP),
    ('pst_rearrange', 'rearrange', 'Rearrange', 'সাজানো', 'Rearrange the words to make sentences:', 'শব্দগুলো সাজিয়ে বাক্য তৈরি কর:', 'PAIR', 1, 5, 70, CURRENT_TIMESTAMP),
    ('pst_short_answer', 'short_answer', 'Short questions', 'সংক্ষিপ্ত প্রশ্ন', 'Answer the following questions:', 'নিচের প্রশ্নগুলোর উত্তর দাও:', 'PAIR', 2, 5, 80, CURRENT_TIMESTAMP),
    ('pst_letter', 'letter', 'Letter', 'পত্র/চিঠি', 'Write a letter:', 'পত্র লিখ:', 'TOPIC', 10, 1, 90, CURRENT_TIMESTAMP),
    ('pst_essay', 'essay', 'Essay', 'রচনা', 'Write an essay:', 'রচনা লিখ:', 'TOPIC', 10, 1, 100, CURRENT_TIMESTAMP),
    ('pst_poem', 'poem', 'Poem', 'কবিতা', 'Recite the poem:', 'কবিতা আবৃত্তি কর:', 'TOPIC', 10, 1, 110, CURRENT_TIMESTAMP),
    ('pst_form_fill', 'form_fill', 'Fill in a form', 'ফরম পূরণ', 'Fill in the form:', 'ফরম পূরণ কর:', 'TABLE', 2, 5, 120, CURRENT_TIMESTAMP),
    ('pst_oral', 'oral', 'Oral', 'মৌখিক', 'Answer orally:', 'মৌখিকভাবে উত্তর দাও:', 'TOPIC', 5, 1, 130, CURRENT_TIMESTAMP),
    ('pst_mcq', 'mcq', 'Tick the correct answer', 'সঠিক উত্তরে টিক', 'Tick the correct answer:', 'সঠিক উত্তরে টিক দাও:', 'MCQ', 1, 10, 140, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

-- Every seeded kind starts out offered for classes 1–5.
INSERT INTO "primary_section_type_classes" ("sectionTypeId", "classId")
SELECT section."id", classroom."id"
FROM "primary_section_types" AS section
CROSS JOIN "classes" AS classroom
WHERE classroom."level" <= 5
ON CONFLICT DO NOTHING;
