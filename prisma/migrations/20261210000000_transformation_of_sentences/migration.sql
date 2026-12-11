-- The paper prints this item as "Transformation of Sentences"; the registry
-- label follows the paper wording so scan detection matches it by name.
UPDATE "primary_section_types"
SET "label" = 'Transformation of Sentences',
    "labelBn" = 'Transformation of Sentences',
    "instruction" = 'Transformation of Sentences',
    "instructionBn" = 'Transformation of Sentences'
WHERE "key" = 'changing_sentences';
