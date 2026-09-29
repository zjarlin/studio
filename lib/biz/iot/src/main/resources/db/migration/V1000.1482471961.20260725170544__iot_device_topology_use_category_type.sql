WITH items(dict_type, value, label, sort, color_type) AS (
    VALUES
        ('iot_device_category_type', 'substation', '变电站', 10, 'primary'),
        ('iot_device_category_type', 'low_voltage', '低压受总', 20, 'warning'),
        ('iot_device_category_type', 'switch', '刀闸', 30, 'danger'),
        ('iot_device_category_type', 'cable', '电缆', 40, 'info'),
        ('iot_device_category_type', 'cabinet', '变电柜', 50, 'success')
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

DELETE FROM "system_dict_data"
WHERE "dict_type" = 'iot_device_category_type'
  AND LOWER("value") IN ('substation', 'low_voltage', 'switch', 'cable', 'cabinet')
  AND "value" NOT IN ('substation', 'low_voltage', 'switch', 'cable', 'cabinet');

UPDATE "iot_device_category"
SET
    "type" = CASE LOWER("type")
        WHEN 'substation' THEN 'substation'
        WHEN 'low_voltage' THEN 'low_voltage'
        WHEN 'switch' THEN 'switch'
        WHEN 'cable' THEN 'cable'
        WHEN 'cabinet' THEN 'cabinet'
    END,
    "update_time" = CURRENT_TIMESTAMP
WHERE LOWER("type") IN ('substation', 'low_voltage', 'switch', 'cable', 'cabinet');

WITH inferred_category_types AS (
    SELECT
        mapping."iot_device_category_do_id" AS category_id,
        MIN(device."node_type") AS category_type
    FROM "device_category_mapping" mapping
    JOIN "iot_device" device ON device."id" = mapping."device_id"
    WHERE device."node_type" IN ('substation', 'low_voltage', 'switch', 'cable', 'cabinet')
    GROUP BY mapping."iot_device_category_do_id"
    HAVING COUNT(DISTINCT device."node_type") = 1
)
UPDATE "iot_device_category" category
SET
    "type" = inferred.category_type,
    "update_time" = CURRENT_TIMESTAMP
FROM inferred_category_types inferred
WHERE category."id" = inferred.category_id
  AND (category."type" IS NULL OR category."type" = '');

WITH required_categories(type, label, sort) AS (
    VALUES
        ('substation', '变电站', 10),
        ('low_voltage', '低压受总', 20),
        ('switch', '刀闸', 30),
        ('cable', '电缆', 40),
        ('cabinet', '变电柜', 50)
), missing_categories AS (
    SELECT required.*
    FROM required_categories required
    WHERE NOT EXISTS (
        SELECT 1
        FROM "iot_device_category" existing
        WHERE existing."type" = required.type
          AND existing."deleted" = 0
    )
), max_id AS (
    SELECT COALESCE(MAX("id"), 0) AS value
    FROM "iot_device_category"
)
INSERT INTO "iot_device_category" (
    "id",
    "name",
    "description",
    "create_time",
    "update_time",
    "deleted",
    "sort",
    "status",
    "type"
)
SELECT
    max_id.value + row_number() OVER (ORDER BY missing.sort, missing.type),
    missing.label,
    '供电拓扑设备分类',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP,
    0,
    missing.sort,
    0,
    missing.type
FROM missing_categories missing
CROSS JOIN max_id;

DELETE FROM "device_category_mapping" mapping
USING "iot_device" device, "iot_device_category" category
WHERE mapping."device_id" = device."id"
  AND mapping."iot_device_category_do_id" = category."id"
  AND device."node_type" IN ('substation', 'low_voltage', 'switch', 'cable', 'cabinet')
  AND category."type" IN ('substation', 'low_voltage', 'switch', 'cable', 'cabinet')
  AND category."type" <> device."node_type";

INSERT INTO "device_category_mapping" ("device_id", "iot_device_category_do_id")
SELECT
    device."id",
    category."id"
FROM "iot_device" device
JOIN LATERAL (
    SELECT candidate."id"
    FROM "iot_device_category" candidate
    WHERE candidate."type" = device."node_type"
      AND candidate."deleted" = 0
    ORDER BY candidate."sort" NULLS LAST, candidate."id"
    LIMIT 1
) category ON TRUE
WHERE device."node_type" IN ('substation', 'low_voltage', 'switch', 'cable', 'cabinet')
  AND NOT EXISTS (
      SELECT 1
      FROM "device_category_mapping" existing_mapping
      JOIN "iot_device_category" existing_category
        ON existing_category."id" = existing_mapping."iot_device_category_do_id"
      WHERE existing_mapping."device_id" = device."id"
        AND existing_category."type" = device."node_type"
  )
ON CONFLICT ("device_id", "iot_device_category_do_id") DO NOTHING;

DROP INDEX IF EXISTS "idx_iot_device_node_type";
ALTER TABLE "iot_device" DROP COLUMN IF EXISTS "node_type";

DELETE FROM "system_dict_data" WHERE "dict_type" = 'node_type';
DELETE FROM "system_dict_type" WHERE "type" = 'node_type';

COMMENT ON COLUMN "iot_device_category"."type" IS '设备分类类型字典 code，供电拓扑以该字段作为唯一分类来源。';
