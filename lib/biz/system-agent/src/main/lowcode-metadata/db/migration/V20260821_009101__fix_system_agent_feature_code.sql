UPDATE application_definition application
SET definition = jsonb_set(
        application.definition,
        '{features}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN feature.value ->> 'targetModule' = ':lib:biz:system-agent'
                    THEN jsonb_set(feature.value, '{featureCode}', '"agent"'::jsonb)
                    ELSE feature.value
                END
                ORDER BY feature.ordinality
            )
            FROM jsonb_array_elements(COALESCE(application.definition -> 'features', '[]'::jsonb))
                WITH ORDINALITY AS feature(value, ordinality)
        ),
        true
    ),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-21 09:11:00'
WHERE EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(application.definition -> 'features', '[]'::jsonb)) feature
    WHERE feature ->> 'targetModule' = ':lib:biz:system-agent'
      AND feature ->> 'featureCode' <> 'agent'
);
