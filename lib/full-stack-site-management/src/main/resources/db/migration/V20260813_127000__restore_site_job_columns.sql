ALTER TABLE biz_job
    ADD COLUMN IF NOT EXISTS summary VARCHAR(512),
    ADD COLUMN IF NOT EXISTS responsibilities VARCHAR(255),
    ADD COLUMN IF NOT EXISTS requirements VARCHAR(255),
    ADD COLUMN IF NOT EXISTS preferred VARCHAR(255);

DO $migration$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'biz_job'
          AND column_name = 'recruitment_requirements'
    ) THEN
        EXECUTE $sql$
            UPDATE biz_job
            SET summary = COALESCE(summary, recruitment_requirements -> 0 ->> 'summary'),
                responsibilities = COALESCE(responsibilities, recruitment_requirements -> 0 ->> 'responsibilities'),
                requirements = COALESCE(requirements, recruitment_requirements -> 0 ->> 'requirements'),
                preferred = COALESCE(preferred, recruitment_requirements -> 0 ->> 'preferred')
            WHERE jsonb_typeof(recruitment_requirements) = 'array'
              AND jsonb_array_length(recruitment_requirements) > 0
        $sql$;
    END IF;
END
$migration$;

ALTER TABLE biz_job
    DROP COLUMN IF EXISTS recruitment_requirements;
