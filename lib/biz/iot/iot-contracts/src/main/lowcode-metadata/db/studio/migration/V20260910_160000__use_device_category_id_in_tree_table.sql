UPDATE lowcode_model
SET route_config = JSONB_SET(
        route_config,
        '{treeTable,queryValueProperty}',
        '"id"'::JSONB,
        TRUE
    ),
    update_time = TIMESTAMP '2026-09-10 16:00:00',
    version = version + 1
WHERE model_code = 'iotDevice'
  AND route_config #>> '{treeTable,treeModelCode}' = 'iotDeviceCategory';
