-- The letter type now writes either an informal letter or a formal application.
-- The instruction is neutral so an application never prints "Write a letter:".
UPDATE "primary_section_types"
SET "label" = 'Letter/Application',
    "labelBn" = 'পত্র/আবেদন',
    "instruction" = 'Write a letter or an application:',
    "instructionBn" = 'পত্র/আবেদন লিখ:'
WHERE "key" = 'letter';
