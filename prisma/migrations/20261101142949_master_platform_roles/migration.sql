-- CreateEnum
CREATE TYPE "RoleScope" AS ENUM ('PLATFORM', 'INSTITUTION');

-- AlterTable
ALTER TABLE "roles" ADD COLUMN     "scope" "RoleScope" NOT NULL DEFAULT 'INSTITUTION';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "platformRoleId" TEXT;

-- CreateIndex
CREATE INDEX "users_platformRoleId_idx" ON "users"("platformRoleId");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_platformRoleId_fkey" FOREIGN KEY ("platformRoleId") REFERENCES "roles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
