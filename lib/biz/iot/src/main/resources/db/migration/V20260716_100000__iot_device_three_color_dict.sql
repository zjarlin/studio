WITH dict_types(name, type, remark, owner_package) AS (
    VALUES
        ('设备三色灯状态', 'iot_device_three_color', 'IoT 模块枚举 EnumDeviceThreeColor', 'iot')
), prepared AS (
    SELECT
        COALESCE(
            (
                SELECT existing."id"
                FROM "system_dict_type" existing
                WHERE existing."type" = dict_types.type
                LIMIT 1
            ),
            (SELECT COALESCE(MAX("id"), 0) + 1 FROM "system_dict_type")
        ) AS id,
        name,
        type,
        remark,
        owner_package
    FROM dict_types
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
FROM prepared
ON CONFLICT ("type") DO UPDATE SET
    "name" = EXCLUDED."name",
    "remark" = EXCLUDED."remark",
    "owner_package" = EXCLUDED."owner_package",
    "status" = EXCLUDED."status",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

WITH items(dict_type, value, label, sort) AS (
    VALUES
        ('iot_device_three_color', 'GREEN', '正常', 10),
        ('iot_device_three_color', 'YELLOW', '警告', 20),
        ('iot_device_three_color', 'RED', '故障', 30)
), prepared AS (
    SELECT
        COALESCE(
            (
                SELECT existing."id"
                FROM "system_dict_data" existing
                WHERE existing."dict_type" = items.dict_type
                  AND existing."value" = items.value
                LIMIT 1
            ),
            (SELECT COALESCE(MAX("id"), 0) FROM "system_dict_data")
                + row_number() OVER (ORDER BY dict_type, sort, value)
        ) AS id,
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
FROM prepared
ON CONFLICT ("value", "dict_type") DO UPDATE SET
    "sort" = EXCLUDED."sort",
    "label" = EXCLUDED."label",
    "status" = EXCLUDED."status",
    "color_type" = EXCLUDED."color_type",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;
