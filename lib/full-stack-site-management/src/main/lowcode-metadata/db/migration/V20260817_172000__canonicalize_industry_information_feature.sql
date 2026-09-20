-- The historical restore used a display-derived feature code. Keep its references,
-- but collapse it into the source package directory used by generated code.
WITH candidates AS (
    SELECT application.id AS application_id, feature
    FROM application_definition application
    CROSS JOIN LATERAL jsonb_array_elements(
        COALESCE(application.definition -> 'features', '[]'::JSONB)
    ) AS item(feature)
    WHERE feature ->> 'targetModule' = ':lib:biz:offcial'
      AND feature ->> 'packageName' = 'site.addzero.biz.site.information'
), canonical AS (
    SELECT DISTINCT ON (application_id)
        application_id,
        feature
    FROM candidates
    ORDER BY
        application_id,
        (feature ->> 'featureCode' = 'information') DESC,
        feature ->> 'featureCode'
), merged_feature AS (
    SELECT
        canonical.application_id,
        canonical.feature || jsonb_build_object(
            'featureCode', 'information',
            'modelCodes', COALESCE(
                (
                    SELECT jsonb_agg(code ORDER BY code)
                    FROM (
                        SELECT DISTINCT reference.code
                        FROM candidates candidate
                        CROSS JOIN LATERAL jsonb_array_elements_text(
                            COALESCE(candidate.feature -> 'modelCodes', '[]'::JSONB)
                        ) AS reference(code)
                        WHERE candidate.application_id = canonical.application_id
                    ) AS model_codes
                ),
                '[]'::JSONB
            ),
            'contractCodes', COALESCE(
                (
                    SELECT jsonb_agg(code ORDER BY code)
                    FROM (
                        SELECT DISTINCT reference.code
                        FROM candidates candidate
                        CROSS JOIN LATERAL jsonb_array_elements_text(
                            COALESCE(candidate.feature -> 'contractCodes', '[]'::JSONB)
                        ) AS reference(code)
                        WHERE candidate.application_id = canonical.application_id
                    ) AS contract_codes
                ),
                '[]'::JSONB
            )
        ) AS feature
    FROM canonical
), merged AS (
    SELECT application_id, jsonb_agg(feature ORDER BY feature ->> 'featureCode') AS features
    FROM (
        SELECT application.id AS application_id, feature
        FROM application_definition application
        CROSS JOIN LATERAL jsonb_array_elements(
            COALESCE(application.definition -> 'features', '[]'::JSONB)
        ) AS item(feature)
        WHERE NOT (
            feature ->> 'targetModule' = ':lib:biz:offcial'
            AND feature ->> 'packageName' = 'site.addzero.biz.site.information'
        )

        UNION ALL

        SELECT application_id, feature
        FROM merged_feature
    ) AS combined
    GROUP BY application_id
)
UPDATE application_definition application
SET definition = jsonb_set(application.definition, '{features}', merged.features, true),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-17 17:20:00'
FROM merged
WHERE application.id = merged.application_id
  AND application.definition -> 'features' IS DISTINCT FROM merged.features;
