-- =====================================================================
-- 西门子 S7 数据区字典（对应 IoT 模块枚举 EnumS7DataArea）
--
-- 数据区：DB(数据块区) / I(输入映像区) / Q(输出映像区) / M(位存储区)
-- value 使用枚举 code（EnumType.Strategy.NAME），与 EnumS7DataArea 保持一致。
-- id 采用动态分配，避免与既有字典硬编码 id 冲突。
-- =====================================================================

-- 1. 字典类型
WITH dict_types(name, type, remark, owner_package) AS (
    VALUES
        ('S7 数据区类型', 'iot_s7_data_area', 'IoT 模块枚举 EnumS7DataArea', 'cn.iocoder.yudao.module.iot.product.enums')
), max_id AS (
    SELECT COALESCE(MAX("id"), 9400036) AS value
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
        ('S7 数据区类型', 'iot_s7_data_area', 'IoT 模块枚举 EnumS7DataArea', 'cn.iocoder.yudao.module.iot.product.enums')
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

-- 2. 字典项
WITH items(dict_type, value, label, sort, color_type) AS (
    VALUES
        ('iot_s7_data_area', 'DB', '数据块区', 10, 'primary'),
        ('iot_s7_data_area', 'I', '输入映像区', 20, 'success'),
        ('iot_s7_data_area', 'Q', '输出映像区', 30, 'warning'),
        ('iot_s7_data_area', 'M', '位存储区', 40, 'info')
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
