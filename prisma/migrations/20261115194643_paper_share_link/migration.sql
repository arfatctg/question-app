-- AlterTable
ALTER TABLE "papers" ADD COLUMN     "shareToken" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "papers_shareToken_key" ON "papers"("shareToken");
