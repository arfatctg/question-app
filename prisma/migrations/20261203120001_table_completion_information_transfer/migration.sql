-- Repoint the existing Information Transfer type at the new table-completion shape.
-- Separate from the ADD VALUE migration: PostgreSQL cannot use a new enum value in
-- the same transaction that adds it.
UPDATE "primary_section_types"
SET "shape" = 'TABLE_COMPLETION'
WHERE "key" = 'information_transfer';
