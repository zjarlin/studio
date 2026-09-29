-- name 已由 BaseNode 提供；清理 100000 兼容迁移曾写入的重复 lowcode_field，避免实体重复声明。
DELETE FROM lowcode_field field
USING lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'iotProductCategory'
  AND field.field_code = 'name';
