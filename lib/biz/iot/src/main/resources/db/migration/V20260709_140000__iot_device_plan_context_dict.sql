WITH dict_types(name, type, remark, owner_package) AS (
    VALUES
        ('IoT 设备启动标识', 'iot_device_start_flag', 'IoT 设备调度方案启动顺序字典', 'iot'),
        ('IoT 设备对应标识', 'iot_device_correspond_flag', 'IoT 设备调度方案优先级/对应标识字典', 'iot')
), max_id AS (
    SELECT COALESCE(MAX("id"), 9400034) AS value
    FROM "system_dict_type"
), to_insert AS (
    SELECT
        max_id.value + row_number() OVER (ORDER BY dict_types.type) AS id,
        dict_types.name,
        dict_types.type,
        dict_types.remark,
        dict_types.owner_package
    FROM dict_types
    CROSS JOIN max_id
    WHERE NOT EXISTS (
        SELECT 1
        FROM "system_dict_type" existing
        WHERE existing."type" = dict_types.type
    )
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
FROM to_insert;

WITH dict_types(name, type, remark, owner_package) AS (
    VALUES
        ('IoT 设备启动标识', 'iot_device_start_flag', 'IoT 设备调度方案启动顺序字典', 'iot'),
        ('IoT 设备对应标识', 'iot_device_correspond_flag', 'IoT 设备调度方案优先级/对应标识字典', 'iot')
)
UPDATE "system_dict_type" target
SET
    "name" = dict_types."name",
    "remark" = dict_types."remark",
    "owner_package" = dict_types."owner_package",
    "status" = 0,
    "deleted" = 0,
    "update_time" = CURRENT_TIMESTAMP
FROM dict_types
WHERE target."type" = dict_types."type";

WITH items(dict_type, value, label, sort, color_type) AS (
    VALUES
        ('iot_device_start_flag', '1', '1', 10, 'primary'),
        ('iot_device_start_flag', '2', '2', 20, 'primary'),
        ('iot_device_start_flag', '3', '3', 30, 'primary'),
        ('iot_device_start_flag', '4', '4', 40, 'primary'),
        ('iot_device_start_flag', '5', '5', 50, 'primary'),
        ('iot_device_start_flag', '6', '6', 60, 'primary'),
        ('iot_device_start_flag', '7', '7', 70, 'primary'),
        ('iot_device_start_flag', '8', '8', 80, 'primary'),
        ('iot_device_start_flag', '9', '9', 90, 'primary'),
        ('iot_device_start_flag', '10', '10', 100, 'primary'),
        ('iot_device_correspond_flag', 'A', 'A', 10, 'success'),
        ('iot_device_correspond_flag', 'B', 'B', 20, 'warning'),
        ('iot_device_correspond_flag', 'C', 'C', 30, 'danger'),
        ('iot_device_correspond_flag', 'D', 'D', 40, 'info')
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
            ) + row_number() OVER (ORDER BY items.dict_type, items.sort, items.value)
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
