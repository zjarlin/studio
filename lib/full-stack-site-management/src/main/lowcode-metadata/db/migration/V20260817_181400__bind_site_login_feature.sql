WITH corporate_application AS (
    SELECT application.id, application.definition
    FROM application_definition application
    WHERE EXISTS (
        SELECT 1
        FROM jsonb_array_elements(COALESCE(application.definition -> 'features', '[]'::JSONB)) feature
        WHERE feature ->> 'targetModule' = ':lib:biz:offcial'
    )
), rewritten AS (
    SELECT
        application.id,
        jsonb_agg(
            CASE
                WHEN feature ->> 'targetModule' = ':lib:biz:offcial'
                    AND feature ->> 'packageName' = 'site.addzero.biz.site.login'
                    THEN feature || jsonb_build_object(
                        'featureCode', 'login',
                        'contractCodes', '["siteLogin"]'::JSONB
                    )
                ELSE feature
            END
            ORDER BY feature ->> 'targetModule', feature ->> 'packageName'
        ) || CASE
            WHEN bool_or(
                feature ->> 'targetModule' = ':lib:biz:offcial'
                AND feature ->> 'packageName' = 'site.addzero.biz.site.login'
            ) THEN '[]'::JSONB
            ELSE jsonb_build_array(
                jsonb_build_object(
                    'featureCode', 'login',
                    'name', '登录',
                    'description', '官网登录校验。',
                    'packageName', 'site.addzero.biz.site.login',
                    'targetModule', ':lib:biz:offcial',
                    'modelCodes', '[]'::JSONB,
                    'contractCodes', '["siteLogin"]'::JSONB
                )
            )
        END AS features
    FROM corporate_application application
    CROSS JOIN LATERAL jsonb_array_elements(
        COALESCE(application.definition -> 'features', '[]'::JSONB)
    ) feature
    GROUP BY application.id
)
UPDATE application_definition application
SET definition = jsonb_set(application.definition, '{features}', rewritten.features, true),
    version = version + 1,
    update_time = CURRENT_TIMESTAMP
FROM rewritten
WHERE application.id = rewritten.id
  AND application.definition -> 'features' IS DISTINCT FROM rewritten.features;
