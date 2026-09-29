-- 旧客户端仍读取子类型历史字段；由生成 Fetcher 按具体类型加载 transient resolver。
UPDATE lowcode_model
SET route_config = jsonb_set(
        COALESCE(route_config, '{}'::JSONB),
        '{fetchPaths}',
        COALESCE(route_config -> 'fetchPaths', '[]'::JSONB) || '["taskStatus"]'::JSONB,
        true
    ),
    update_time = TIMESTAMP '2026-08-19 02:02:00'
WHERE model_code IN ('iotMaintenanceTask', 'iotRepairTask', 'iotMalfunction');

UPDATE lowcode_model
SET route_config = jsonb_set(
        COALESCE(route_config, '{}'::JSONB),
        '{fetchPaths}',
        COALESCE(route_config -> 'fetchPaths', '[]'::JSONB) || '["status", "taskNo"]'::JSONB,
        true
    ),
    update_time = TIMESTAMP '2026-08-19 02:02:00'
WHERE model_code = 'iotPatrolTask';

UPDATE lowcode_model
SET route_config = jsonb_set(
        COALESCE(route_config, '{}'::JSONB),
        '{fetchPaths}',
        '["device.*", "deviceId", "taskStatus", "status", "taskNo"]'::JSONB,
        true
    ),
    update_time = TIMESTAMP '2026-08-19 02:02:00'
WHERE model_code = 'iotWorkOrder';
