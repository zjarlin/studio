UPDATE lowcode_model
SET route_config = jsonb_set(
        COALESCE(route_config, '{}'::JSONB),
        '{enabledOperations}',
        (
            SELECT jsonb_agg(operation ORDER BY operation)
            FROM (
                SELECT jsonb_array_elements_text(
                    COALESCE(route_config -> 'enabledOperations', '[]'::JSONB)
                ) AS operation
                UNION
                SELECT 'PAGE'
            ) operations
        ),
        true
    ),
    update_time = TIMESTAMP '2026-08-21 14:01:00'
WHERE model_code = 'iotPatrolTask';

WITH obsolete_operations(model_code, operation_code) AS (
    VALUES
        ('iotPatrolRoute', 'listPatrolRoutePoints'),
        ('iotPatrolRoute', 'updatePatrolRoutePoints'),
        ('iotPatrolTask', 'pagePatrolTasks')
)
UPDATE lowcode_model model
SET route_config = jsonb_set(
        COALESCE(model.route_config, '{}'::JSONB),
        '{customOperations}',
        COALESCE(
            (
                SELECT jsonb_agg(operation.value ORDER BY operation.ordinality)
                FROM jsonb_array_elements(COALESCE(model.route_config -> 'customOperations', '[]'::JSONB))
                    WITH ORDINALITY AS operation(value, ordinality)
                WHERE NOT EXISTS (
                    SELECT 1
                    FROM obsolete_operations obsolete
                    WHERE obsolete.model_code = model.model_code
                      AND obsolete.operation_code = operation.value ->> 'operationCode'
                )
            ),
            '[]'::JSONB
        ),
        true
    ),
    update_time = TIMESTAMP '2026-08-21 14:01:00'
WHERE model.model_code IN (
    SELECT DISTINCT obsolete.model_code
    FROM obsolete_operations obsolete
);

WITH obsolete_operations(contract_code, operation_code) AS (
    VALUES
        ('iotPatrolRouteApplication', 'findPoints'),
        ('iotPatrolRouteApplication', 'updatePoints'),
        ('iotPatrolTaskApplication', 'findPage')
)
UPDATE lowcode_api_contract contract
SET operations = COALESCE(
        (
            SELECT jsonb_agg(operation.value ORDER BY operation.ordinality)
            FROM jsonb_array_elements(COALESCE(contract.operations, '[]'::JSONB))
                WITH ORDINALITY AS operation(value, ordinality)
            WHERE NOT EXISTS (
                SELECT 1
                FROM obsolete_operations obsolete
                WHERE obsolete.contract_code = contract.contract_code
                  AND obsolete.operation_code = operation.value ->> 'operationCode'
            )
        ),
        '[]'::JSONB
    ),
    version = contract.version + 1,
    update_time = TIMESTAMP '2026-08-21 14:01:00'
WHERE contract.contract_code IN (
    SELECT DISTINCT obsolete.contract_code
    FROM obsolete_operations obsolete
);

WITH updated AS (
    SELECT application.application_id,
        jsonb_agg(
            CASE
                WHEN feature.value ->> 'packageName' = 'site.addzero.biz.iot.inspection'
                     AND feature.value ->> 'targetModule' = ':lib:biz:iot'
                    THEN jsonb_set(
                        feature.value,
                        '{dtoCodes}',
                        COALESCE(
                            (
                                SELECT jsonb_agg(dto_code ORDER BY dto_code)
                                FROM jsonb_array_elements_text(
                                    COALESCE(feature.value -> 'dtoCodes', '[]'::JSONB)
                                ) AS dto(dto_code)
                                WHERE dto_code NOT IN (
                                    'iotPatrolTaskPageInput',
                                    'updatePatrolRoutePointsInput'
                                )
                            ),
                            '[]'::JSONB
                        ),
                        true
                    )
                ELSE feature.value
            END
            ORDER BY feature.ordinality
        ) AS features
    FROM application_definition application
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(application.definition -> 'features', '[]'::JSONB))
        WITH ORDINALITY AS feature(value, ordinality)
    GROUP BY application.application_id
)
UPDATE application_definition application
SET definition = jsonb_set(application.definition, '{features}', updated.features, true),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-21 14:01:00'
FROM updated
WHERE updated.application_id = application.application_id;

DELETE FROM lowcode_dto
WHERE dto_code IN (
    'iotPatrolTaskPageInput',
    'updatePatrolRoutePointsInput'
);
