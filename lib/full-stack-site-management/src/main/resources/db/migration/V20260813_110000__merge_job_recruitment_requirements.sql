ALTER TABLE biz_job
    ADD COLUMN recruitment_requirements JSONB NOT NULL DEFAULT '[]'::JSONB;

UPDATE biz_job
SET recruitment_requirements = jsonb_build_array(
    jsonb_strip_nulls(
        jsonb_build_object(
            'summary', summary,
            'responsibilities', responsibilities,
            'requirements', requirements,
            'preferred', preferred
        )
    )
)
WHERE summary IS NOT NULL
   OR responsibilities IS NOT NULL
   OR requirements IS NOT NULL
   OR preferred IS NOT NULL;

ALTER TABLE biz_job
    ALTER COLUMN recruitment_requirements DROP DEFAULT,
    DROP COLUMN summary,
    DROP COLUMN responsibilities,
    DROP COLUMN requirements,
    DROP COLUMN preferred;
