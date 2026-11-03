UPDATE lowcode_model
SET route_config = JSONB_SET(
        COALESCE(route_config, '{}'::JSONB),
        '{menu}',
        '{"enabled":true}'::JSONB,
        TRUE
    ),
    update_time = TIMESTAMP '2026-09-05 09:00:00',
    version = version + 1
WHERE model_code IN ('iotProduct', 'iotDevice')
  AND route_config -> 'menu' IS DISTINCT FROM '{"enabled":true}'::JSONB;

UPDATE lowcode_model
SET route_config = route_config - 'menu',
    update_time = TIMESTAMP '2026-09-05 09:00:00',
    version = version + 1
WHERE model_code = 'iotProductCategory'
  AND route_config ? 'menu';
