/*
  Warnings:

  - You are about to drop the column `assigneeId` on the `exams` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "exams" DROP CONSTRAINT "exams_assigneeId_fkey";

-- DropIndex
DROP INDEX "exams_institutionId_assigneeId_idx";

-- AlterTable
ALTER TABLE "exams" DROP COLUMN "assigneeId";

-- AlterTable
ALTER TABLE "papers" ADD COLUMN     "setName" TEXT,
ADD COLUMN     "setNameBn" TEXT,
ADD COLUMN     "updatedById" TEXT;

-- CreateTable
CREATE TABLE "teaching_assignments" (
    "id" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "classId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teaching_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "teaching_assignments_classId_subjectId_idx" ON "teaching_assignments"("classId", "subjectId");

-- CreateIndex
CREATE UNIQUE INDEX "teaching_assignments_membershipId_classId_subjectId_key" ON "teaching_assignments"("membershipId", "classId", "subjectId");

-- CreateIndex
CREATE INDEX "papers_slotId_idx" ON "papers"("slotId");

-- AddForeignKey
ALTER TABLE "teaching_assignments" ADD CONSTRAINT "teaching_assignments_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teaching_assignments" ADD CONSTRAINT "teaching_assignments_classId_fkey" FOREIGN KEY ("classId") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teaching_assignments" ADD CONSTRAINT "teaching_assignments_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "papers" ADD CONSTRAINT "papers_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
