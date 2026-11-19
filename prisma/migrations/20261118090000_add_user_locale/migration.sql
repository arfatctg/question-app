-- Each account may carry its own interface language; null follows the platform default.
ALTER TABLE "users" ADD COLUMN "locale" TEXT;
