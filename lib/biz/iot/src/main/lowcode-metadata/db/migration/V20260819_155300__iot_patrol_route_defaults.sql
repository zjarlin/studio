-- 巡检路线创建接口未提交的系统字段由元数据提供稳定默认值。
UPDATE lowcode_field field
SET default_value = defaults.default_value
FROM (
    VALUES
        ('deleted', '0'),
        ('status', '0')
) AS defaults(field_code, default_value)
INNER JOIN lowcode_model model ON model.model_code = 'iotPatrolRoute'
WHERE field.model_id = model.id
  AND field.field_code = defaults.field_code;
