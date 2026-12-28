-- CreateTable
CREATE TABLE "institution_holidays" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "title" TEXT NOT NULL,
    "titleBn" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "institution_holidays_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "institution_holidays_institutionId_startDate_endDate_idx" ON "institution_holidays"("institutionId", "startDate", "endDate");

-- AddForeignKey
ALTER TABLE "institution_holidays" ADD CONSTRAINT "institution_holidays_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "institution_holidays" ADD CONSTRAINT "institution_holidays_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
