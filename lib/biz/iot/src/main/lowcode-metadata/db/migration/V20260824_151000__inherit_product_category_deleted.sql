-- 产品分类复用通用逻辑删除能力，不再重复声明 deleted 字段。
UPDATE lowcode_model
SET entity_config = JSONB_SET(
        COALESCE(entity_config, '{}'::JSONB),
        '{baseModels}',
        JSONB_BUILD_ARRAY('BASE_ENTITY', 'DELETED')
    ),
    update_time = TIMESTAMP '2026-08-24 15:10:00',
    version = version + 1
WHERE model_code = 'iotProductCategory';

DELETE FROM lowcode_field field
USING lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'iotProductCategory'
  AND field.field_code = 'deleted';
