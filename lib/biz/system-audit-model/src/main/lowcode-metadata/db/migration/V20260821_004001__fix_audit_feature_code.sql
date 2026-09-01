UPDATE application_definition application
SET definition = jsonb_set(
        application.definition,
        '{features}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN feature.value ->> 'packageName' = 'site.addzero.platform.persistence.model'
                    THEN feature.value || jsonb_build_object('featureCode', 'model')
                    ELSE feature.value
                END
                ORDER BY feature.ordinality
            )
            FROM jsonb_array_elements(application.definition -> 'features')
                WITH ORDINALITY AS feature(value, ordinality)
        )
    ),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-21 00:40:01'
WHERE EXISTS (
    SELECT 1
    FROM jsonb_array_elements(application.definition -> 'features') feature
    WHERE feature ->> 'packageName' = 'site.addzero.platform.persistence.model'
      AND feature ->> 'featureCode' <> 'model'
);
