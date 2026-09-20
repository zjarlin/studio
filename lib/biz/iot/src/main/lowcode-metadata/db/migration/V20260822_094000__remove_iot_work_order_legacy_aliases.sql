-- 收敛 JOINED 工单模型：子类型只暴露根实体的编号和状态，不再生成兼容别名或 Resolver。
WITH aliases(model_code, property_codes) AS (
    VALUES
        ('iotMaintenanceTask', ARRAY['taskStatus']),
        ('iotRepairTask', ARRAY['taskStatus']),
        ('iotPatrolTask', ARRAY['status', 'taskNo']),
        ('iotMalfunction', ARRAY['taskStatus'])
)
UPDATE lowcode_model model
SET entity_config = jsonb_set(
        COALESCE(model.entity_config, '{}'::JSONB),
        '{transientProperties}',
        COALESCE(
            (
                SELECT jsonb_agg(property.value ORDER BY property.ordinality)
                FROM jsonb_array_elements(
                    COALESCE(model.entity_config -> 'transientProperties', '[]'::JSONB)
                ) WITH ORDINALITY AS property(value, ordinality)
                WHERE NOT (property.value ->> 'propertyCode' = ANY (aliases.property_codes))
            ),
            '[]'::JSONB
        ),
        true
    ),
    update_time = TIMESTAMP '2026-08-22 09:40:00'
FROM aliases
WHERE model.model_code = aliases.model_code;

UPDATE lowcode_model model
SET route_config = jsonb_set(
        COALESCE(model.route_config, '{}'::JSONB),
        '{fetchPaths}',
        COALESCE(
            (
                SELECT jsonb_agg(path.value ORDER BY path.ordinality)
                FROM jsonb_array_elements(
                    COALESCE(model.route_config -> 'fetchPaths', '[]'::JSONB)
                ) WITH ORDINALITY AS path(value, ordinality)
                WHERE path.value #>> '{}' NOT IN ('taskStatus', 'status', 'taskNo')
            ),
            '[]'::JSONB
        ),
        true
    ),
    update_time = TIMESTAMP '2026-08-22 09:40:00'
WHERE model.model_code IN (
    'iotWorkOrder',
    'iotMaintenanceTask',
    'iotRepairTask',
    'iotPatrolTask',
    'iotMalfunction'
);

-- Excel 元数据也使用根实体的规范状态列；查询 DTO 的 taskStatus 参数仍是业务筛选条件。
UPDATE lowcode_model model
SET route_config = jsonb_set(
        jsonb_set(
            COALESCE(model.route_config, '{}'::JSONB),
            '{excel,importColumns}',
            COALESCE(
                (
                    SELECT jsonb_agg(
                        CASE
                            WHEN column_value.value ->> 'name' = 'taskStatus'
                                THEN jsonb_set(column_value.value, '{name}', '"workOrderStatus"'::JSONB)
                            ELSE column_value.value
                        END
                        ORDER BY column_value.ordinality
                    )
                    FROM jsonb_array_elements(
                        COALESCE(model.route_config #> '{excel,importColumns}', '[]'::JSONB)
                    ) WITH ORDINALITY AS column_value(value, ordinality)
                ),
                '[]'::JSONB
            ),
            true
        ),
        '{excel,exportColumns}',
        COALESCE(
            (
                SELECT jsonb_agg(
                    CASE
                        WHEN column_value.value ->> 'name' = 'taskStatus'
                            THEN jsonb_set(column_value.value, '{name}', '"workOrderStatus"'::JSONB)
                        ELSE column_value.value
                    END
                    ORDER BY column_value.ordinality
                )
                FROM jsonb_array_elements(
                    COALESCE(model.route_config #> '{excel,exportColumns}', '[]'::JSONB)
                ) WITH ORDINALITY AS column_value(value, ordinality)
            ),
            '[]'::JSONB
        ),
        true
    ),
    update_time = TIMESTAMP '2026-08-22 09:40:00'
WHERE model.model_code = 'iotRepairTask';
