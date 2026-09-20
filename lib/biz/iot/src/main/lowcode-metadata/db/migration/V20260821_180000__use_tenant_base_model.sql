UPDATE lowcode_model
SET entity_config = jsonb_set(
        COALESCE(entity_config, '{}'::JSONB),
        '{baseModels}',
        '["BASE_ENTITY", "TENANT"]'::JSONB,
        TRUE
    ),
    update_time = TIMESTAMP '2026-08-21 18:00:00',
    version = version + 1
WHERE model_code = 'iotFaultAlarm'
  AND target_module = ':lib:biz:iot';

DELETE FROM lowcode_field field
USING lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'iotFaultAlarm'
  AND model.target_module = ':lib:biz:iot'
  AND field.field_code = 'tenantId';
