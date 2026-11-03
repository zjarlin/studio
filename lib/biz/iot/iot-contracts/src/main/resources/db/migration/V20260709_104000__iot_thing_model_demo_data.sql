WITH dict_types(id, name, type, remark, owner_package) AS (
    VALUES
        (9400032, 'IoT 物模型属性', 'iot_thing_model_access_mode', 'IoT 物模型属性读写模式字典', 'iot'),
        (9400033, 'IoT 物模型数据类型', 'iot_thing_model_data_type', 'IoT 物模型数据类型字典', 'iot')
)
INSERT INTO "system_dict_type" (
    "id",
    "name",
    "type",
    "status",
    "remark",
    "owner_package",
    "creator",
    "create_time",
    "updater",
    "update_time",
    "deleted"
)
SELECT
    id,
    name,
    type,
    0,
    remark,
    owner_package,
    NULL,
    CURRENT_TIMESTAMP,
    NULL,
    CURRENT_TIMESTAMP,
    0
FROM dict_types
ON CONFLICT ("type") DO UPDATE SET
    "name" = EXCLUDED."name",
    "remark" = EXCLUDED."remark",
    "owner_package" = EXCLUDED."owner_package",
    "status" = EXCLUDED."status",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

WITH items(dict_type, value, label, sort, color_type) AS (
    VALUES
        ('iot_thing_model_access_mode', 'READ_ONLY', '只读', 10, 'primary'),
        ('iot_thing_model_access_mode', 'READ_WRITE', '读写', 20, 'success'),
        ('iot_thing_model_access_mode', 'WRITE_ONLY', '只写', 30, 'warning'),
        ('iot_thing_model_data_type', 'FLOAT', '浮点型', 10, 'primary'),
        ('iot_thing_model_data_type', 'INT', '整型', 20, 'success'),
        ('iot_thing_model_data_type', 'BOOL', '布尔型', 30, 'warning'),
        ('iot_thing_model_data_type', 'TEXT', '文本型', 40, 'info'),
        ('iot_thing_model_unit', 'm³', '立方米', 5, ''),
        ('iot_thing_model_unit', 'dBm', '分贝毫瓦', 6, '')
), numbered_items AS (
    SELECT
        940003200 + ROW_NUMBER() OVER (ORDER BY dict_type, sort) AS id,
        dict_type,
        value,
        label,
        sort,
        color_type
    FROM items
)
INSERT INTO "system_dict_data" (
    "id",
    "sort",
    "label",
    "value",
    "dict_type",
    "status",
    "color_type",
    "css_class",
    "remark",
    "creator",
    "create_time",
    "updater",
    "update_time",
    "deleted"
)
SELECT
    id,
    sort,
    label,
    value,
    dict_type,
    0,
    color_type,
    '',
    '',
    NULL,
    CURRENT_TIMESTAMP,
    NULL,
    CURRENT_TIMESTAMP,
    0
FROM numbered_items
ON CONFLICT ("value", "dict_type") DO UPDATE SET
    "label" = EXCLUDED."label",
    "sort" = EXCLUDED."sort",
    "status" = EXCLUDED."status",
    "color_type" = EXCLUDED."color_type",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

INSERT INTO "iot_product" (
    "id",
    "name",
    "product_key",
    "manufacturer",
    "model",
    "description",
    "data_format",
    "net_type",
    "auth_type",
    "state",
    "type",
    "deleted",
    "create_time",
    "update_time"
) VALUES (
    962000003000,
    '演示环境监测产品',
    'DEMO_ENV_MONITOR',
    'Demo',
    'ENV-MONITOR-DEMO',
    '用于演示运行数据物模型的环境监测产品',
    0,
    0,
    0,
    1,
    'DEVICE',
    0,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO UPDATE SET
    "name" = EXCLUDED."name",
    "product_key" = EXCLUDED."product_key",
    "manufacturer" = EXCLUDED."manufacturer",
    "model" = EXCLUDED."model",
    "description" = EXCLUDED."description",
    "data_format" = EXCLUDED."data_format",
    "net_type" = EXCLUDED."net_type",
    "auth_type" = EXCLUDED."auth_type",
    "state" = EXCLUDED."state",
    "type" = EXCLUDED."type",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

WITH thing_models(id, name, identifier, access_mode, data_type, unit, description, property_spec) AS (
    VALUES
        (962000003001, '当前温度', 'CurrentTemperature', 'READ_ONLY', 'FLOAT', '°C', '设备实时采集的温度数据', '{"type":"FLOAT","unit":"°C","accessMode":"READ_ONLY"}'),
        (962000003002, '累计流量', 'TotalFlow', 'READ_ONLY', 'FLOAT', 'm³', '设备累计计量的总流量', '{"type":"FLOAT","unit":"m³","accessMode":"READ_ONLY"}'),
        (962000003003, '信号强度', 'SignalStrength', 'READ_ONLY', 'INT', 'dBm', '设备当前网络信号强度', '{"type":"INT","unit":"dBm","accessMode":"READ_ONLY"}')
)
INSERT INTO "iot_thing_model" (
    "id",
    "product_id",
    "name",
    "identifier",
    "type",
    "access_mode",
    "data_type",
    "unit",
    "description",
    "property_spec",
    "status",
    "deleted",
    "create_time",
    "update_time"
)
SELECT
    id,
    962000003000,
    name,
    identifier,
    '1',
    access_mode,
    data_type,
    unit,
    description,
    property_spec,
    0,
    0,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM thing_models
ON CONFLICT ("id") DO UPDATE SET
    "product_id" = EXCLUDED."product_id",
    "name" = EXCLUDED."name",
    "identifier" = EXCLUDED."identifier",
    "type" = EXCLUDED."type",
    "access_mode" = EXCLUDED."access_mode",
    "data_type" = EXCLUDED."data_type",
    "unit" = EXCLUDED."unit",
    "description" = EXCLUDED."description",
    "property_spec" = EXCLUDED."property_spec",
    "status" = EXCLUDED."status",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;
