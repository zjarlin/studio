UPDATE lowcode_model
SET entity_config = (COALESCE(entity_config, '{}'::JSONB) - 'superTypes') || JSONB_BUILD_OBJECT(
        'baseMode', 'INHERITED',
        'baseModels', CASE model_code
            WHEN 'iotDevice' THEN JSONB_BUILD_ARRAY('NODE', 'AUDIT', 'DELETED', 'STATUS', 'TENANT')
            WHEN 'iotProduct' THEN JSONB_BUILD_ARRAY('NODE', 'AUDIT', 'DELETED', 'DESCRIPTION', 'REMARK')
            WHEN 'iotDeviceCategory' THEN JSONB_BUILD_ARRAY('NODE', 'AUDIT', 'DELETED', 'STATUS', 'DESCRIPTION', 'SORT')
            WHEN 'iotProductCategory' THEN JSONB_BUILD_ARRAY('NODE', 'AUDIT', 'DELETED', 'STATUS', 'DESCRIPTION', 'SORT', 'TENANT')
        END
    ),
    update_time = TIMESTAMP '2026-08-24 17:02:00',
    version = version + 1
WHERE model_code IN ('iotDevice', 'iotProduct', 'iotDeviceCategory', 'iotProductCategory');

DELETE FROM lowcode_field field
USING lowcode_model model
WHERE field.model_id = model.id
  AND (
      (model.model_code = 'iotDevice' AND field.field_code IN ('name', 'deleted', 'status', 'tenantId'))
      OR (model.model_code = 'iotProduct' AND field.field_code IN ('name', 'deleted', 'description', 'remark'))
      OR (model.model_code = 'iotDeviceCategory' AND field.field_code IN ('name', 'deleted', 'status', 'description', 'sort'))
      OR (model.model_code = 'iotProductCategory' AND field.field_code IN ('name', 'deleted', 'status', 'description', 'sort', 'tenantId'))
  );
