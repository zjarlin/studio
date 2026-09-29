-- 巡检点、路线和计划的编号由 CRUD 保存前 Hook 补齐，普通写操作交给生成的通用 CRUD。
UPDATE lowcode_model
SET route_config = jsonb_set(
        jsonb_set(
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
        '{customOperations}',
        COALESCE(
            (
                SELECT jsonb_agg(operation.value ORDER BY operation.ordinality)
                FROM jsonb_array_elements(COALESCE(route_config -> 'customOperations', '[]'::JSONB))
                    WITH ORDINALITY AS operation(value, ordinality)
                WHERE operation.value ->> 'operationCode' NOT IN (
                    'createPatrolPoint',
                    'upsertPatrolPoint',
                    'createPatrolRoute',
                    'upsertPatrolRoute',
                    'createPatrolPlan',
                    'upsertPatrolPlan'
                )
            ),
            '[]'::JSONB
        ),
        true
    ),
    update_time = TIMESTAMP '2026-08-21 16:00:00'
WHERE model_code IN ('iotPatrolPoint', 'iotPatrolRoute', 'iotPatrolPlan');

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
    description = '生成巡检任务。',
    version = version + 1,
    update_time = TIMESTAMP '2026-08-21 16:00:00'
WHERE contract_code = 'iotPatrolPlanApplication';

WITH updated AS (
    SELECT application.application_id,
        jsonb_agg(
            CASE
                WHEN feature.value ->> 'packageName' = 'site.addzero.biz.iot.inspection'
                     AND feature.value ->> 'targetModule' = ':lib:biz:iot'
                    THEN jsonb_set(
                        feature.value,
                        '{contractCodes}',
                        COALESCE(
                            (
                                SELECT jsonb_agg(contract_code ORDER BY contract_code)
                                FROM jsonb_array_elements_text(
                                    COALESCE(feature.value -> 'contractCodes', '[]'::JSONB)
                                ) AS contract(contract_code)
                                WHERE contract_code NOT IN (
                                    'iotPatrolPointApplication',
                                    'iotPatrolRouteApplication'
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
    update_time = TIMESTAMP '2026-08-21 16:00:00'
FROM updated
WHERE updated.application_id = application.application_id;

DELETE FROM lowcode_api_contract
WHERE contract_code IN ('iotPatrolPointApplication', 'iotPatrolRouteApplication');
