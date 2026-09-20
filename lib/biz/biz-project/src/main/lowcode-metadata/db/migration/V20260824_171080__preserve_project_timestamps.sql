UPDATE lowcode_model
SET entity_config = JSONB_SET(
        COALESCE(entity_config, '{}'::JSONB),
        '{baseModels}',
        '["NODE", "CREATE_TIME", "UPDATE_TIME", "AUDIT", "DELETED", "STATUS", "DESCRIPTION"]'::JSONB
    ),
    update_time = TIMESTAMP '2026-08-24 17:11:00',
    version = version + 1
WHERE model_code = 'iotProject';
