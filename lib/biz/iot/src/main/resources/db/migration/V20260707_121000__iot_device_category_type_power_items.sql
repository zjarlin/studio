WITH items(dict_type, value, label, sort, color_type) AS (
    VALUES
        ('iot_device_category_type', 'substation', '变电站', 10, ''),
        ('iot_device_category_type', 'low_voltage', '低压受总', 20, ''),
        ('iot_device_category_type', 'cabinet', '变电柜', 30, ''),
        ('iot_device_category_type', 'switch', '刀闸', 40, ''),
        ('iot_device_category_type', 'cable', '电缆', 50, '')
), prepared AS (
    SELECT
        COALESCE(
            (
                SELECT "id"
                FROM "system_dict_data"
                WHERE "dict_type" = items.dict_type
                  AND "value" = items.value
                LIMIT 1
            ),
            (
                SELECT COALESCE(MAX("id"), 0)
                FROM "system_dict_data"
            ) + row_number() OVER (ORDER BY items.sort, items.value)
        ) AS id,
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
