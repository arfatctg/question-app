-- CreateEnum
CREATE TYPE "DataTransferKind" AS ENUM ('BACKUP', 'RESTORE');

-- CreateEnum
CREATE TYPE "DataTransferStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- CreateTable
CREATE TABLE "data_transfer_jobs" (
    "id" TEXT NOT NULL,
    "kind" "DataTransferKind" NOT NULL,
    "status" "DataTransferStatus" NOT NULL DEFAULT 'QUEUED',
    "scope" TEXT NOT NULL,
    "institutionId" TEXT,
    "categories" JSONB NOT NULL DEFAULT '[]',
    "phase" TEXT NOT NULL DEFAULT 'queued',
    "totalSteps" INTEGER NOT NULL DEFAULT 0,
    "doneSteps" INTEGER NOT NULL DEFAULT 0,
    "cursor" JSONB,
    "rowCounts" JSONB NOT NULL DEFAULT '{}',
    "fileName" TEXT,
    "filePath" TEXT,
    "fileSize" INTEGER,
    "error" TEXT,
    "actorId" TEXT,
    "meta" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "data_transfer_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "data_transfer_jobs_institutionId_kind_createdAt_idx" ON "data_transfer_jobs"("institutionId", "kind", "createdAt");

-- CreateIndex
CREATE INDEX "data_transfer_jobs_status_updatedAt_idx" ON "data_transfer_jobs"("status", "updatedAt");

-- AddForeignKey
ALTER TABLE "data_transfer_jobs" ADD CONSTRAINT "data_transfer_jobs_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_transfer_jobs" ADD CONSTRAINT "data_transfer_jobs_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
