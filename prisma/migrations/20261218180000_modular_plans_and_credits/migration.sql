-- AlterTable
ALTER TABLE "institutions" ADD COLUMN "paperCredits" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN "entitlements" JSONB;
