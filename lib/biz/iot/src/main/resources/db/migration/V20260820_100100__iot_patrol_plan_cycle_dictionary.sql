-- 运行库提供与低代码元数据一致的巡检计划周期选项。
WITH dictionary_data(name, type, remark, owner_package) AS (
    VALUES
        ('巡检计划周期', 'iot_patrol_plan_cycle_type', '巡检计划执行周期', 'iot')
), next_id AS (
    SELECT COALESCE(MAX("id"), 0) + 1 AS value
    FROM "system_dict_type"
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
    next_id.value,
    dictionary_data.name,
    dictionary_data.type,
    0,
    dictionary_data.remark,
    dictionary_data.owner_package,
    NULL,
    CURRENT_TIMESTAMP,
    NULL,
    CURRENT_TIMESTAMP,
    0
FROM dictionary_data
CROSS JOIN next_id
ON CONFLICT ("type") DO UPDATE SET
    "name" = EXCLUDED."name",
    "status" = EXCLUDED."status",
    "remark" = EXCLUDED."remark",
    "owner_package" = EXCLUDED."owner_package",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

WITH items(value, label, sort, color_type) AS (
    VALUES
        ('day', '日', 10, 'primary'),
        ('week', '周', 20, 'success'),
        ('month', '月', 30, 'warning'),
        ('quarter', '季度', 40, 'danger'),
        ('year', '年度', 50, 'info')
), prepared AS (
    SELECT
        COALESCE(
            (
                SELECT "id"
                FROM "system_dict_data"
                WHERE "dict_type" = 'iot_patrol_plan_cycle_type'
                  AND "value" = items.value
                LIMIT 1
            ),
            (
                SELECT COALESCE(MAX("id"), 0)
                FROM "system_dict_data"
            ) + row_number() OVER (ORDER BY items.sort)
        ) AS id,
        items.value,
        items.label,
        items.sort,
        items.color_type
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
    prepared.id,
    prepared.sort,
    prepared.label,
    prepared.value,
    'iot_patrol_plan_cycle_type',
    0,
    prepared.color_type,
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
