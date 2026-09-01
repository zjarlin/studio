UPDATE lowcode_model
SET entity_config = COALESCE(entity_config, '{}'::JSONB)
        - 'inheritanceSubtype'
        - 'inheritanceRoot',
    update_time = TIMESTAMP '2026-08-24 17:12:50',
    version = version + 1
WHERE model_code IN ('iotDevice', 'iotProduct', 'iotDeviceCategory', 'iotProductCategory');
