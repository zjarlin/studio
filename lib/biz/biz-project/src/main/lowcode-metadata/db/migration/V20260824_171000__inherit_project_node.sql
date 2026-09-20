UPDATE lowcode_model
SET entity_config = (COALESCE(entity_config, '{}'::JSONB) - 'superTypes') || JSONB_BUILD_OBJECT(
        'baseMode', 'INHERITED',
        'baseModels', JSONB_BUILD_ARRAY('NODE', 'AUDIT', 'DELETED', 'STATUS', 'DESCRIPTION')
    ),
    update_time = TIMESTAMP '2026-08-24 17:00:00',
    version = version + 1
WHERE model_code = 'iotProject';

DELETE FROM lowcode_field field
USING lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'iotProject'
  AND field.field_code IN ('name', 'deleted', 'status', 'description');
