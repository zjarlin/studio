UPDATE "system_dict_data"
SET
    "value" = 'inclusion',
    "label" = '包含',
    "update_time" = CURRENT_TIMESTAMP
WHERE "dict_type" = 'iot_device_relation'
  AND "value" = '包含';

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
    9413001,
    10,
    '包含',
    'inclusion',
    'iot_device_relation',
    0,
    'primary',
    '',
    NULL,
    NULL,
    CURRENT_TIMESTAMP,
    NULL,
    CURRENT_TIMESTAMP,
    0
WHERE NOT EXISTS (
    SELECT 1
    FROM "system_dict_data"
    WHERE "dict_type" = 'iot_device_relation'
      AND "value" = 'inclusion'
);

UPDATE "iot_device_relation"
SET
    "relation" = 'inclusion',
    "update_time" = CURRENT_TIMESTAMP
WHERE "relation" = '包含';
