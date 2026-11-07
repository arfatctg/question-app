-- CreateEnum
CREATE TYPE "BookStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "BookContentKind" AS ENUM ('HEADING', 'SUBHEADING', 'NORMAL', 'LIST_ITEM');

-- CreateEnum
CREATE TYPE "BookContentSource" AS ENUM ('AI', 'MANUAL');

-- CreateEnum
CREATE TYPE "BookReportReason" AS ENUM ('WRONG_CONTENT', 'MISSPELLING', 'MISSING_CONTENT', 'OTHER');

-- CreateEnum
CREATE TYPE "BookReportStatus" AS ENUM ('OPEN', 'RESOLVED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "BookJobStatus" AS ENUM ('QUEUED', 'EXTRACTING', 'REVIEW', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BookChunkStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "books" (
    "id" TEXT NOT NULL,
    "classSubjectId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "titleBn" TEXT,
    "version" TEXT NOT NULL,
    "language" "QuestionLanguage" NOT NULL DEFAULT 'BN',
    "status" "BookStatus" NOT NULL DEFAULT 'DRAFT',
    "order" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sourceKey" TEXT,
    "sourceSize" INTEGER,
    "sourceChecksum" TEXT,
    "pageCount" INTEGER,
    "contentStartPage" INTEGER,
    "printedOffset" INTEGER,
    "publishedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "books_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "book_chapters" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "chapterId" TEXT,
    "title" TEXT NOT NULL,
    "titleBn" TEXT,
    "order" INTEGER NOT NULL,
    "pageStart" INTEGER,
    "pageEnd" INTEGER,
    "tocPage" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "book_chapters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "book_contents" (
    "id" TEXT NOT NULL,
    "bookChapterId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "kind" "BookContentKind" NOT NULL DEFAULT 'NORMAL',
    "html" TEXT NOT NULL,
    "plainText" TEXT NOT NULL,
    "pageNumber" INTEGER,
    "source" "BookContentSource" NOT NULL DEFAULT 'AI',
    "jobId" TEXT,
    "chunkIndex" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "book_contents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "book_content_reports" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "contentId" TEXT NOT NULL,
    "reporterId" TEXT,
    "reason" "BookReportReason" NOT NULL,
    "note" TEXT,
    "status" "BookReportStatus" NOT NULL DEFAULT 'OPEN',
    "snapshot" JSONB NOT NULL,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "book_content_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "book_extraction_jobs" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "status" "BookJobStatus" NOT NULL DEFAULT 'QUEUED',
    "provider" TEXT,
    "model" TEXT,
    "totalPages" INTEGER NOT NULL,
    "frontMatterEnd" INTEGER,
    "chunkSize" INTEGER NOT NULL DEFAULT 8,
    "chunksTotal" INTEGER NOT NULL DEFAULT 0,
    "chunksDone" INTEGER NOT NULL DEFAULT 0,
    "tokensUsed" INTEGER NOT NULL DEFAULT 0,
    "tokenBudget" INTEGER NOT NULL,
    "maxPages" INTEGER NOT NULL DEFAULT 400,
    "outline" JSONB,
    "warnings" JSONB,
    "error" TEXT,
    "createdById" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "book_extraction_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "book_extraction_chunks" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "index" INTEGER NOT NULL,
    "pageStart" INTEGER NOT NULL,
    "pageEnd" INTEGER NOT NULL,
    "status" "BookChunkStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "tokensUsed" INTEGER,
    "error" TEXT,
    "rawOutput" JSONB,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "book_extraction_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "books_classSubjectId_status_idx" ON "books"("classSubjectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "books_classSubjectId_order_key" ON "books"("classSubjectId", "order");

-- CreateIndex
CREATE INDEX "book_chapters_chapterId_idx" ON "book_chapters"("chapterId");

-- CreateIndex
CREATE UNIQUE INDEX "book_chapters_bookId_order_key" ON "book_chapters"("bookId", "order");

-- CreateIndex
CREATE INDEX "book_contents_bookChapterId_chunkIndex_idx" ON "book_contents"("bookChapterId", "chunkIndex");

-- CreateIndex
CREATE UNIQUE INDEX "book_contents_bookChapterId_order_key" ON "book_contents"("bookChapterId", "order");

-- CreateIndex
CREATE INDEX "book_content_reports_institutionId_status_idx" ON "book_content_reports"("institutionId", "status");

-- CreateIndex
CREATE INDEX "book_content_reports_contentId_status_idx" ON "book_content_reports"("contentId", "status");

-- CreateIndex
CREATE INDEX "book_extraction_jobs_bookId_status_idx" ON "book_extraction_jobs"("bookId", "status");

-- CreateIndex
CREATE INDEX "book_extraction_jobs_status_updatedAt_idx" ON "book_extraction_jobs"("status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "book_extraction_chunks_jobId_index_key" ON "book_extraction_chunks"("jobId", "index");

-- AddForeignKey
ALTER TABLE "books" ADD CONSTRAINT "books_classSubjectId_fkey" FOREIGN KEY ("classSubjectId") REFERENCES "class_subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "books" ADD CONSTRAINT "books_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_chapters" ADD CONSTRAINT "book_chapters_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "books"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_chapters" ADD CONSTRAINT "book_chapters_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "chapters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_contents" ADD CONSTRAINT "book_contents_bookChapterId_fkey" FOREIGN KEY ("bookChapterId") REFERENCES "book_chapters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_content_reports" ADD CONSTRAINT "book_content_reports_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_content_reports" ADD CONSTRAINT "book_content_reports_contentId_fkey" FOREIGN KEY ("contentId") REFERENCES "book_contents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_content_reports" ADD CONSTRAINT "book_content_reports_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_content_reports" ADD CONSTRAINT "book_content_reports_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_extraction_jobs" ADD CONSTRAINT "book_extraction_jobs_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "books"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "book_extraction_chunks" ADD CONSTRAINT "book_extraction_chunks_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "book_extraction_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
