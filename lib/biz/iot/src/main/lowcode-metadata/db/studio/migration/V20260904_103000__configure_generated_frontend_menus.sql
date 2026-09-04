UPDATE lowcode_model
SET route_config = JSONB_SET(
        COALESCE(route_config, '{}'::JSONB),
        '{menu}',
        '{"enabled":true}'::JSONB,
        TRUE
    ),
    update_time = TIMESTAMP '2026-09-04 10:30:00',
    version = version + 1
WHERE model_code IN ('iotProduct', 'iotDevice', 'iotProductCategory');
