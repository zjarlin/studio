UPDATE lowcode_model
SET entity_config = JSONB_SET(
        COALESCE(entity_config, '{}'::JSONB),
        '{baseModels}',
        CASE model_code
            WHEN 'iotDevice' THEN '["NODE", "CREATE_TIME", "UPDATE_TIME", "AUDIT", "DELETED", "STATUS", "TENANT"]'::JSONB
            WHEN 'iotProduct' THEN '["NODE", "CREATE_TIME", "UPDATE_TIME", "AUDIT", "DELETED", "DESCRIPTION", "REMARK"]'::JSONB
            WHEN 'iotDeviceCategory' THEN '["NODE", "CREATE_TIME", "UPDATE_TIME", "AUDIT", "DELETED", "STATUS", "DESCRIPTION", "SORT"]'::JSONB
            WHEN 'iotProductCategory' THEN '["NODE", "CREATE_TIME", "UPDATE_TIME", "AUDIT", "DELETED", "STATUS", "DESCRIPTION", "SORT", "TENANT"]'::JSONB
        END
    ),
    update_time = TIMESTAMP '2026-08-24 17:13:10',
    version = version + 1
WHERE model_code IN ('iotDevice', 'iotProduct', 'iotDeviceCategory', 'iotProductCategory');
