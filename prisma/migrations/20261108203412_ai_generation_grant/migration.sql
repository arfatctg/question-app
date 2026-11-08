-- AlterEnum
ALTER TYPE "AiJobKind" ADD VALUE 'GENERATE_QUESTIONS';

-- CreateTable
CREATE TABLE "ai_generation_grants" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "questionsLimit" INTEGER NOT NULL,
    "runsLimit" INTEGER NOT NULL,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_generation_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_generation_grant_roles" (
    "grantId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,

    CONSTRAINT "ai_generation_grant_roles_pkey" PRIMARY KEY ("grantId","roleId")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_generation_grants_institutionId_key" ON "ai_generation_grants"("institutionId");

-- AddForeignKey
ALTER TABLE "ai_generation_grants" ADD CONSTRAINT "ai_generation_grants_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_generation_grant_roles" ADD CONSTRAINT "ai_generation_grant_roles_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "ai_generation_grants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_generation_grant_roles" ADD CONSTRAINT "ai_generation_grant_roles_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
