-- CreateEnum
CREATE TYPE "PaperExportStatus" AS ENUM ('PENDING', 'READY', 'FAILED');

-- CreateTable
CREATE TABLE "paper_exports" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "paperId" TEXT NOT NULL,
    "version" INTEGER,
    "status" "PaperExportStatus" NOT NULL DEFAULT 'PENDING',
    "options" JSONB NOT NULL DEFAULT '{}',
    "fileName" TEXT,
    "storageKey" TEXT,
    "sizeBytes" INTEGER,
    "error" TEXT,
    "requestedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "paper_exports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "paper_exports_institutionId_createdAt_idx" ON "paper_exports"("institutionId", "createdAt");

-- CreateIndex
CREATE INDEX "paper_exports_paperId_createdAt_idx" ON "paper_exports"("paperId", "createdAt");

-- AddForeignKey
ALTER TABLE "paper_exports" ADD CONSTRAINT "paper_exports_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_exports" ADD CONSTRAINT "paper_exports_paperId_fkey" FOREIGN KEY ("paperId") REFERENCES "papers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "paper_exports" ADD CONSTRAINT "paper_exports_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
