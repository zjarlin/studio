UPDATE lowcode_model
SET name = 'IoT 维修任务详情',
    route_config = jsonb_set(
        jsonb_set(
            COALESCE(route_config, '{}'::JSONB),
            '{displayName}',
            to_jsonb('IoT 维修任务详情'::TEXT),
            true
        ),
        '{description}',
        to_jsonb('IoT 维修任务详情'::TEXT),
        true
    ),
    update_time = TIMESTAMP '2026-08-24 08:15:00'
WHERE model_code = 'iotRepairTaskRecord';
