-- 告警列表复用标准分页，并由后端按关联设备名称、编码筛选。
UPDATE lowcode_model
SET route_config = jsonb_set(
        jsonb_set(route_config, '{enabledOperations}', (
            SELECT jsonb_agg(operation ORDER BY operation)
            FROM (
                SELECT jsonb_array_elements_text(route_config -> 'enabledOperations') AS operation
                UNION SELECT 'PAGE'
            ) operations
        )),
        '{fetchPaths}', (
            SELECT jsonb_agg(path ORDER BY path)
            FROM (
                SELECT jsonb_array_elements_text(route_config -> 'fetchPaths') AS path
                UNION SELECT 'device.categories.name'
            ) paths
        )
    ),
    update_time = TIMESTAMP '2026-10-07 18:00:00'
WHERE model_code = 'iotFaultAlarm';

WITH query_data(id, order_no, query_code, label) AS (
    VALUES
        (-20261007180001, 100, 'deviceName', '设备名称'),
        (-20261007180002, 101, 'deviceCode', '设备编码')
), upserted_queries AS (
    INSERT INTO lowcode_query (
        id, create_time, update_time, model_id, order_no, query_code, label, query_logic
    )
    SELECT query_data.id, TIMESTAMP '2026-10-07 18:00:00', TIMESTAMP '2026-10-07 18:00:00',
        model.id, query_data.order_no, query_data.query_code, query_data.label, 'AND'
    FROM query_data
    JOIN lowcode_model model ON model.model_code = 'iotFaultAlarm'
    ON CONFLICT (model_id, query_code) DO UPDATE SET
        update_time = EXCLUDED.update_time, order_no = EXCLUDED.order_no, label = EXCLUDED.label
    RETURNING id, query_code
), condition_data(id, query_code, field_code) AS (
    VALUES
        (-20261007180011, 'deviceName', 'device.name'),
        (-20261007180012, 'deviceCode', 'device.deviceKey')
)
INSERT INTO lowcode_query_condition (
    id, create_time, update_time, query_id, order_no, field_code,
    query_operator, value_type, param_name
)
SELECT condition_data.id, TIMESTAMP '2026-10-07 18:00:00', TIMESTAMP '2026-10-07 18:00:00',
    query.id, 1, condition_data.field_code, 'LIKE', 'SINGLE', condition_data.query_code
FROM condition_data
JOIN upserted_queries query ON query.query_code = condition_data.query_code
ON CONFLICT (query_id, order_no) DO UPDATE SET
    update_time = EXCLUDED.update_time, field_code = EXCLUDED.field_code,
    query_operator = EXCLUDED.query_operator, value_type = EXCLUDED.value_type,
    param_name = EXCLUDED.param_name;
