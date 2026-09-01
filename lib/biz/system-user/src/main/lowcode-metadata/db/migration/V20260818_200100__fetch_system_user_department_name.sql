-- Formula 不属于默认标量 Fetcher，显式加入用户响应契约。
UPDATE lowcode_model model
SET route_config = jsonb_set(
        COALESCE(model.route_config, '{}'::JSONB),
        '{fetchPaths}',
        CASE
            WHEN COALESCE(model.route_config -> 'fetchPaths', '[]'::JSONB) ? 'deptName'
                THEN COALESCE(model.route_config -> 'fetchPaths', '[]'::JSONB)
            ELSE COALESCE(model.route_config -> 'fetchPaths', '[]'::JSONB) || '["deptName"]'::JSONB
        END,
        TRUE
    ),
    update_time = TIMESTAMP '2026-08-18 20:01:00',
    version = model.version + 1
WHERE model.model_code = 'systemUser';
