-- CreateEnum
CREATE TYPE "StaffCategory" AS ENUM ('ADMINISTRATION', 'TEACHER', 'ACCOUNTANT', 'OFFICE_STAFF', 'LIBRARIAN', 'LAB_ASSISTANT', 'PEON', 'SECURITY', 'CLEANER', 'DRIVER', 'OTHER');

-- CreateEnum
CREATE TYPE "StaffStatus" AS ENUM ('ACTIVE', 'ON_LEAVE', 'INACTIVE');

-- CreateTable
CREATE TABLE "staff_members" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "membershipId" TEXT,
    "employeeCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameBn" TEXT,
    "category" "StaffCategory" NOT NULL DEFAULT 'TEACHER',
    "designation" TEXT,
    "designationBn" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "joiningDate" DATE,
    "monthlySalary" INTEGER,
    "status" "StaffStatus" NOT NULL DEFAULT 'ACTIVE',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "staff_members_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "staff_members_membershipId_key" ON "staff_members"("membershipId");

-- CreateIndex
CREATE UNIQUE INDEX "staff_members_institutionId_employeeCode_key" ON "staff_members"("institutionId", "employeeCode");

-- CreateIndex
CREATE INDEX "staff_members_institutionId_status_idx" ON "staff_members"("institutionId", "status");

-- CreateIndex
CREATE INDEX "staff_members_institutionId_category_idx" ON "staff_members"("institutionId", "category");

-- AddForeignKey
ALTER TABLE "staff_members" ADD CONSTRAINT "staff_members_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_members" ADD CONSTRAINT "staff_members_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "memberships"("id") ON DELETE SET NULL ON UPDATE CASCADE;
