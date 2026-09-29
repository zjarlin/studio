WITH dict_type(id, name, type, remark, owner_package) AS (
    VALUES
        (9400031, 'IoT 设备事件类型', 'iot_device_event_type', 'IoT 模块枚举 EnumIotDeviceEventType', 'iot')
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
    "deleted",
    "deleted_time"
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
    0,
    NULL
FROM dict_type
ON CONFLICT ("type") DO UPDATE SET
    "name" = EXCLUDED."name",
    "remark" = EXCLUDED."remark",
    "owner_package" = EXCLUDED."owner_package",
    "status" = EXCLUDED."status",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

WITH items(dict_type, value, label, sort) AS (
    VALUES
        ('iot_device_event_type', 'ONLINE', '上线', 10),
        ('iot_device_event_type', 'OFFLINE', '离线', 20),
        ('iot_device_event_type', 'HEARTBEAT_LOST', '心跳丢失', 30)
), numbered AS (
    SELECT
        9431000 + row_number() OVER (ORDER BY dict_type, sort, value) AS id,
        dict_type,
        value,
        label,
        sort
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
    '',
    '',
    NULL,
    NULL,
    CURRENT_TIMESTAMP,
    NULL,
    CURRENT_TIMESTAMP,
    0
FROM numbered
ON CONFLICT ("value", "dict_type") DO UPDATE SET
    "sort" = EXCLUDED."sort",
    "label" = EXCLUDED."label",
    "status" = EXCLUDED."status",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;
