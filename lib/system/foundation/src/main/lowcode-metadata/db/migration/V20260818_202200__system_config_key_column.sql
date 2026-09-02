-- Kotlin 属性名保持为 key，数据库继续使用既有的 config_key 列。
UPDATE lowcode_field field
SET db_column = 'config_key',
    update_time = TIMESTAMP '2026-08-18 20:22:00'
FROM lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'systemConfig'
  AND field.field_code = 'key'
  AND field.db_column IS DISTINCT FROM 'config_key';
