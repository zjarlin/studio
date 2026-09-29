UPDATE lowcode_api_contract
SET operations = (
        SELECT jsonb_agg(operation.value ORDER BY operation.ordinality)
        FROM jsonb_array_elements(operations) WITH ORDINALITY AS operation(value, ordinality)
        WHERE operation.value ->> 'operationCode' NOT IN ('findPage', 'findDetail')
    ),
    description = '故障预警处理状态流转。',
    version = version + 1,
    update_time = TIMESTAMP '2026-08-21 12:10:00'
WHERE contract_code = 'powerFaultPredictionApplication';

UPDATE lowcode_model
SET route_config = jsonb_set(
        route_config,
        '{enabledOperations}',
        (
            SELECT jsonb_agg(operation ORDER BY operation)
            FROM (
                SELECT jsonb_array_elements_text(
                    COALESCE(route_config -> 'enabledOperations', '[]'::jsonb)
                ) AS operation
                UNION
                SELECT 'PAGE'
            ) operations
        ),
        true
    ),
    version = version + 1,
    update_time = TIMESTAMP '2026-08-21 12:10:00'
WHERE model_code = 'powerFaultPrediction';

WITH updated AS (
    SELECT application.application_id,
           jsonb_agg(
               CASE
                   WHEN feature.value ->> 'packageName' = 'site.addzero.biz.iot.prediction'
                       THEN jsonb_set(
                           feature.value,
                           '{dtoCodes}',
                           COALESCE(
                               (
                                   SELECT jsonb_agg(dto.value ORDER BY dto.ordinality)
                                   FROM jsonb_array_elements_text(
                                       COALESCE(feature.value -> 'dtoCodes', '[]'::jsonb)
                                   ) WITH ORDINALITY AS dto(value, ordinality)
                                   WHERE dto.value <> 'powerFaultPredictionPageInput'
                               ),
                               '[]'::jsonb
                           ),
                           true
                       )
                   ELSE feature.value
               END
               ORDER BY feature.ordinality
           ) AS features
    FROM application_definition application
    CROSS JOIN LATERAL jsonb_array_elements(
        COALESCE(application.definition -> 'features', '[]'::jsonb)
    ) WITH ORDINALITY AS feature(value, ordinality)
    GROUP BY application.application_id
)
UPDATE application_definition application
SET definition = jsonb_set(application.definition, '{features}', updated.features, true),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-21 12:10:00'
FROM updated
WHERE updated.application_id = application.application_id;

DELETE FROM lowcode_dto
WHERE dto_code = 'powerFaultPredictionPageInput';
