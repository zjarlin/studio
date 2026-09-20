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
                SELECT unnest(ARRAY['CREATE', 'UPSERT'])
            ) operations
        ),
        true
    ),
    update_time = TIMESTAMP '2026-08-21 14:44:08'
WHERE model_code = 'iotPatrolTask';

UPDATE lowcode_model
SET route_config = jsonb_set(
        COALESCE(route_config, '{}'::JSONB),
        '{customOperations}',
        COALESCE(
            (
                SELECT jsonb_agg(operation.value ORDER BY operation.ordinality)
                FROM jsonb_array_elements(COALESCE(route_config -> 'customOperations', '[]'::JSONB))
                    WITH ORDINALITY AS operation(value, ordinality)
                WHERE operation.value ->> 'operationCode' NOT IN (
                    'createPatrolTask',
                    'upsertPatrolTask'
                )
            ),
            '[]'::JSONB
        ),
        true
    ),
    update_time = TIMESTAMP '2026-08-21 14:44:08'
WHERE model_code = 'iotPatrolTask';

UPDATE lowcode_api_contract
SET operations = COALESCE(
        (
            SELECT jsonb_agg(operation.value ORDER BY operation.ordinality)
            FROM jsonb_array_elements(COALESCE(operations, '[]'::JSONB))
                WITH ORDINALITY AS operation(value, ordinality)
            WHERE operation.value ->> 'operationCode' NOT IN ('create', 'upsert')
        ),
        '[]'::JSONB
    ),
    version = version + 1,
    update_time = TIMESTAMP '2026-08-21 14:44:08'
WHERE contract_code = 'iotPatrolTaskApplication';
