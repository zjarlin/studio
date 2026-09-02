ALTER TABLE ${studioSchema}.lowcode_function
    DROP CONSTRAINT IF EXISTS lowcode_function_language_check;

ALTER TABLE ${studioSchema}.lowcode_function
    ALTER COLUMN language SET DEFAULT 'JEXL';

ALTER TABLE ${studioSchema}.lowcode_function
    ADD CONSTRAINT lowcode_function_language_check
        CHECK (language IN ('JEXL', 'GROOVY'));
