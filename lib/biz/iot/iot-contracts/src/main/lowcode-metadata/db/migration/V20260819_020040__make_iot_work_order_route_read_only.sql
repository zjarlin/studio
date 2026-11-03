-- 聚合根只承担跨类型查询；写操作必须经过具体工单的领域入口。
UPDATE lowcode_model
SET route_config = jsonb_set(
        COALESCE(route_config, '{}'::JSONB),
        '{enabledOperations}',
        '["GET", "LIST_BY_CONDITION", "PAGE", "SIMPLE_LIST"]'::JSONB,
        true
    ),
    update_time = TIMESTAMP '2026-08-19 02:04:00'
WHERE model_code = 'iotWorkOrder';
