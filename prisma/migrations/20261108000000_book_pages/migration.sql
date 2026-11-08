-- CreateEnum
CREATE TYPE "BookPageSource" AS ENUM ('AI', 'MANUAL');

-- DropForeignKey
ALTER TABLE "book_content_reports" DROP CONSTRAINT "book_content_reports_contentId_fkey";

-- DropForeignKey
ALTER TABLE "book_content_reports" DROP CONSTRAINT "book_content_reports_institutionId_fkey";

-- DropForeignKey
ALTER TABLE "book_content_reports" DROP CONSTRAINT "book_content_reports_reporterId_fkey";

-- DropForeignKey
ALTER TABLE "book_content_reports" DROP CONSTRAINT "book_content_reports_resolvedById_fkey";

-- DropForeignKey
ALTER TABLE "book_contents" DROP CONSTRAINT "book_contents_bookChapterId_fkey";

-- AlterTable
ALTER TABLE "book_extraction_jobs" ADD COLUMN     "bookChapterId" TEXT,
ADD COLUMN     "sourceKey" TEXT;

-- DropTable
DROP TABLE "book_content_reports";

-- DropTable
DROP TABLE "book_contents";

-- DropEnum
DROP TYPE "BookContentKind";

-- DropEnum
DROP TYPE "BookContentSource";

-- CreateTable
CREATE TABLE "book_pages" (
    "id" TEXT NOT NULL,
    "bookChapterId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "pageNumber" INTEGER,
    "pdfPage" INTEGER,
    "html" TEXT NOT NULL,
    "plainText" TEXT NOT NULL,
    "source" "BookPageSource" NOT NULL DEFAULT 'AI',
    "jobId" TEXT,
    "chunkIndex" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "book_pages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "book_page_reports" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "reporterId" TEXT,
    "reason" "BookReportReason" NOT NULL,
    "note" TEXT,
    "status" "BookReportStatus" NOT NULL DEFAULT 'OPEN',
    "snapshot" JSONB NOT NULL,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "book_page_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "book_pages_bookChapterId_chunkIndex_idx" ON "book_pages"("bookChapterId", "chunkIndex");

-- CreateIndex
CREATE UNIQUE INDEX "book_pages_bookChapterId_order_key" ON "book_pages"("bookChapterId", "order");

-- CreateIndex
CREATE INDEX "book_page_reports_institutionId_status_idx" ON "book_page_reports"("institutionId", "status");

-- CreateIndex
CREATE INDEX "book_page_reports_pageId_status_idx" ON "book_page_reports"("pageId", "status");

-- AddForeignKey
ALTER TABLE "book_pages" ADD CONSTRAINT "book_pages_bookChapterId_fkey" FOREIGN KEY ("bookChapterId") REFERENCES "book_chapters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_page_reports" ADD CONSTRAINT "book_page_reports_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_page_reports" ADD CONSTRAINT "book_page_reports_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "book_pages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_page_reports" ADD CONSTRAINT "book_page_reports_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_page_reports" ADD CONSTRAINT "book_page_reports_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

