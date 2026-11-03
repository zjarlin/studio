WITH items(dict_type, value, label, sort, color_type) AS (
    VALUES
        ('iot_device_category_type', '0', '直连设备', 30, 'default'),
        ('iot_device_category_type', '1', '网关子设备', 40, 'warning'),
        ('iot_device_category_type', '2', '网关设备', 50, 'success')
), numbered AS (
    SELECT
        9415000 + row_number() OVER (ORDER BY dict_type, sort, value) AS id,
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
FROM numbered
ON CONFLICT ("value", "dict_type") DO UPDATE SET
    "sort" = EXCLUDED."sort",
    "label" = EXCLUDED."label",
    "status" = EXCLUDED."status",
    "color_type" = EXCLUDED."color_type",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;
