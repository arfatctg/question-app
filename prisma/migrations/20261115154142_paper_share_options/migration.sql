-- AlterTable
ALTER TABLE "papers" ADD COLUMN     "shareOptions" JSONB;

-- The product is named EDUnEXAM; a stored "Question Paper" is the old default.
UPDATE "platform_settings"
SET value = jsonb_set(value, '{platformName}', '"EDUnEXAM"')
WHERE key = 'platform.defaults' AND value->>'platformName' = 'Question Paper';
