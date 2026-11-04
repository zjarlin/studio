-- 公司简介和站点配置直接使用实体 CRUD，功能目录不再引用重复 Contract。
WITH rewritten AS (
    SELECT
        application.id,
        jsonb_agg(
            CASE
                WHEN feature ->> 'packageName' IN (
                    'site.addzero.biz.site.about',
                    'site.addzero.biz.site.config'
                ) THEN
                    jsonb_set(
                        feature,
                        '{contractCodes}',
                        COALESCE(
                            (
                                SELECT jsonb_agg(code ORDER BY ordinal)
                                FROM jsonb_array_elements_text(
                                    COALESCE(feature -> 'contractCodes', '[]'::JSONB)
                                ) WITH ORDINALITY contract(code, ordinal)
                                WHERE code NOT IN ('companyProfile', 'siteConfig')
                            ),
                            '[]'::JSONB
                        ),
                        true
                    )
                ELSE feature
            END
            ORDER BY ordinal
        ) AS features
    FROM application_definition application
    CROSS JOIN LATERAL jsonb_array_elements(
        COALESCE(application.definition -> 'features', '[]'::JSONB)
    ) WITH ORDINALITY item(feature, ordinal)
    WHERE application.status = 1
    GROUP BY application.id
)
UPDATE application_definition application
SET definition = jsonb_set(application.definition, '{features}', rewritten.features, true),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-19 14:27:00'
FROM rewritten
WHERE application.id = rewritten.id
  AND application.definition -> 'features' IS DISTINCT FROM rewritten.features;
