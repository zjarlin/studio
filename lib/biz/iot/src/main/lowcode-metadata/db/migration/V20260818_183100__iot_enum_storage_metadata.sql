-- IoT 枚举字段显式声明与 Jimmer @EnumType 一致的数据库存储方式。
UPDATE lowcode_field field
SET enum_storage = mapping.enum_storage
FROM (
    VALUES
        ('iotMaintenanceTask', 'taskStatus', 'ORDINAL'),
        ('iotThingModel', 'type', 'NAME')
) AS mapping(model_code, field_code, enum_storage)
INNER JOIN lowcode_model model ON model.model_code = mapping.model_code
WHERE field.model_id = model.id
  AND field.field_code = mapping.field_code;
