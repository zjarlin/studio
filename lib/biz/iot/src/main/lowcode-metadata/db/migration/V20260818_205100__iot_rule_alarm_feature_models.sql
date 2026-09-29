-- 已发布功能目录通过增量迁移关联新模型，保留旧 Flyway 脚本不可变。
UPDATE application_definition application
SET definition = jsonb_set(
        application.definition,
        '{features}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN feature ->> 'targetModule' = ':lib:biz:iot'
                        AND feature ->> 'featureCode' = 'alarm'
                        THEN jsonb_set(
                            feature,
                            '{modelCodes}',
                            '["iotAlertConfig", "iotFaultAlarm"]'::JSONB
                        )
                    WHEN feature ->> 'targetModule' = ':lib:biz:iot'
                        AND feature ->> 'featureCode' = 'rule'
                        THEN jsonb_set(
                            feature,
                            '{modelCodes}',
                            '["iotRule", "iotSceneRule"]'::JSONB
                        )
                    ELSE feature
                END
                ORDER BY ordinal
            )
            FROM jsonb_array_elements(
                COALESCE(application.definition -> 'features', '[]'::JSONB)
            ) WITH ORDINALITY AS current_feature(feature, ordinal)
        ),
        false
    ),
    update_time = TIMESTAMP '2026-08-18 20:51:00'
WHERE EXISTS (
    SELECT 1
    FROM jsonb_array_elements(
        COALESCE(application.definition -> 'features', '[]'::JSONB)
    ) feature
    WHERE feature ->> 'targetModule' = ':lib:biz:iot'
      AND feature ->> 'featureCode' IN ('alarm', 'rule')
);
