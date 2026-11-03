ALTER TABLE "iot_device"
    ADD COLUMN IF NOT EXISTS "power_supply_type" TEXT;

COMMENT ON COLUMN "iot_device"."power_supply_type" IS '供电拓扑类型。';

CREATE INDEX IF NOT EXISTS "idx_iot_device_power_supply_type"
    ON "iot_device" ("power_supply_type");

WITH dict_types(name, type, remark, owner_package) AS (
    VALUES
        ('IoT 设备供电拓扑类型', 'iot_device_power_supply_type', 'IoT 设备供电拓扑路径节点分类字典', 'iot')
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
        ('IoT 设备供电拓扑类型', 'iot_device_power_supply_type', 'IoT 设备供电拓扑路径节点分类字典', 'iot')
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
        ('iot_device_power_supply_type', 'substation', '变电站', 10, 'primary'),
        ('iot_device_power_supply_type', 'cabinet', '变电柜', 20, 'success'),
        ('iot_device_power_supply_type', 'low_voltage', '低压受总', 30, 'warning'),
        ('iot_device_power_supply_type', 'cable', '电缆', 40, 'info'),
        ('iot_device_power_supply_type', 'switch', '刀闸', 50, 'danger')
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

WITH power_types(value) AS (
    VALUES
        ('substation'),
        ('cabinet'),
        ('low_voltage'),
        ('cable'),
        ('switch')
), mapped AS (
    SELECT DISTINCT ON (mapping."device_id")
        mapping."device_id",
        category."type" AS power_supply_type
    FROM "device_category_mapping" mapping
    JOIN "iot_device_category" category
      ON category."id" = mapping."iot_device_category_do_id"
    JOIN power_types
      ON power_types.value = category."type"
    ORDER BY mapping."device_id", category."sort" NULLS LAST, category."id"
)
UPDATE "iot_device" device
SET
    "power_supply_type" = mapped.power_supply_type,
    "update_time" = CURRENT_TIMESTAMP
FROM mapped
WHERE device."id" = mapped."device_id"
  AND (device."power_supply_type" IS NULL OR device."power_supply_type" = '');

UPDATE "iot_device"
SET
    "power_supply_type" = CASE
        WHEN "device_family" IN ('变电站') THEN 'substation'
        WHEN "device_family" IN ('换电柜', '变电柜', '配电柜') THEN 'cabinet'
        WHEN "device_family" IN ('低压受总') THEN 'low_voltage'
        WHEN "device_family" IN ('电缆', '线缆') THEN 'cable'
        WHEN "device_family" IN ('刀闸', '开关刀闸', '开关') THEN 'switch'
        ELSE "power_supply_type"
    END,
    "update_time" = CURRENT_TIMESTAMP
WHERE ("power_supply_type" IS NULL OR "power_supply_type" = '')
  AND "device_family" IN ('变电站', '换电柜', '变电柜', '配电柜', '低压受总', '电缆', '线缆', '刀闸', '开关刀闸', '开关');

WITH demo_devices(id, name, device_key, serial_number, industry_type, device_family, power_supply_type, tenant_id) AS (
    VALUES
        (962000001000, '玻璃园区变电站', 'GLASS-SUBSTATION', 'GLASS-SUBSTATION', '玻璃制造', '变电站', 'substation', 1),
        (962000001001, '玻璃产线总变电柜', 'GLASS-CABINET-MAIN', 'GLASS-CABINET-MAIN', '玻璃制造', '变电柜', 'cabinet', 1),
        (962000001002, '玻璃产线低压受总', 'GLASS-LOW-VOLTAGE', 'GLASS-LOW-VOLTAGE', '玻璃制造', '低压受总', 'low_voltage', 1),
        (962000001011, '钢化炉高负载电缆', 'GLASS-CABLE-TEMPERING', 'GLASS-CABLE-TEMPERING', '玻璃制造', '电缆', 'cable', 1),
        (962000001012, '前处理公辅电缆', 'GLASS-CABLE-AUX', 'GLASS-CABLE-AUX', '玻璃制造', '电缆', 'cable', 1),
        (962000001021, '钢化炉共用刀闸', 'GLASS-SWITCH-TEMPERING', 'GLASS-SWITCH-TEMPERING', '玻璃制造', '刀闸', 'switch', 1),
        (962000001022, '前处理共用刀闸', 'GLASS-SWITCH-PRE', 'GLASS-SWITCH-PRE', '玻璃制造', '刀闸', 'switch', 1),
        (962000001023, '公辅设备刀闸', 'GLASS-SWITCH-AUX', 'GLASS-SWITCH-AUX', '玻璃制造', '刀闸', 'switch', 1),
        (962000001101, '1#钢化炉', 'GLASS-TEMP-FURNACE-01', 'GLASS-TEMP-FURNACE-01', '玻璃制造', '钢化炉', NULL, 1),
        (962000001102, '2#钢化炉', 'GLASS-TEMP-FURNACE-02', 'GLASS-TEMP-FURNACE-02', '玻璃制造', '钢化炉', NULL, 1),
        (962000001103, '玻璃清洗机', 'GLASS-WASHER-01', 'GLASS-WASHER-01', '玻璃制造', '清洗机', NULL, 1),
        (962000001104, '玻璃干燥机', 'GLASS-DRYER-01', 'GLASS-DRYER-01', '玻璃制造', '干燥机', NULL, 1),
        (962000001105, '空压机 A', 'GLASS-AIR-COMP-A', 'GLASS-AIR-COMP-A', '玻璃制造', '空压机', NULL, 1)
)
INSERT INTO "iot_device" (
    "id",
    "name",
    "device_key",
    "serial_number",
    "industry_type",
    "device_family",
    "power_supply_type",
    "tenant_id",
    "deleted",
    "create_time",
    "update_time"
)
SELECT
    id,
    name,
    device_key,
    serial_number,
    industry_type,
    device_family,
    power_supply_type,
    tenant_id,
    0,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM demo_devices
ON CONFLICT ("id") DO UPDATE SET
    "name" = EXCLUDED."name",
    "device_key" = EXCLUDED."device_key",
    "serial_number" = EXCLUDED."serial_number",
    "industry_type" = EXCLUDED."industry_type",
    "device_family" = EXCLUDED."device_family",
    "power_supply_type" = EXCLUDED."power_supply_type",
    "tenant_id" = EXCLUDED."tenant_id",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

DELETE FROM "iot_device_relation"
WHERE "id" BETWEEN 962000002000 AND 962000002099;

WITH demo_relations(id, from_device_id, to_device_id) AS (
    VALUES
        (962000002000, 962000001000, 962000001001),
        (962000002001, 962000001001, 962000001002),
        (962000002002, 962000001002, 962000001011),
        (962000002012, 962000001002, 962000001012),
        (962000002003, 962000001011, 962000001021),
        (962000002004, 962000001012, 962000001022),
        (962000002005, 962000001012, 962000001023),
        (962000002006, 962000001021, 962000001101),
        (962000002007, 962000001021, 962000001102),
        (962000002008, 962000001022, 962000001103),
        (962000002009, 962000001022, 962000001104),
        (962000002010, 962000001023, 962000001105),
        (962000002011, 962000001023, 962000001104)
)
INSERT INTO "iot_device_relation" (
    "id",
    "from_device_id",
    "to_device_id",
    "relation",
    "remark",
    "deleted",
    "create_time",
    "update_time"
)
SELECT
    id,
    from_device_id,
    to_device_id,
    'inclusion',
    '玻璃制造供电拓扑演示关系',
    0,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM demo_relations
ON CONFLICT ("id") DO UPDATE SET
    "from_device_id" = EXCLUDED."from_device_id",
    "to_device_id" = EXCLUDED."to_device_id",
    "relation" = EXCLUDED."relation",
    "remark" = EXCLUDED."remark",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

UPDATE "iot_device_category"
SET
    "type" = NULL,
    "update_time" = CURRENT_TIMESTAMP
WHERE "type" IN ('substation', 'cabinet', 'low_voltage', 'cable', 'switch');

DELETE FROM "system_dict_data"
WHERE "dict_type" = 'iot_device_category_type'
  AND "value" IN ('substation', 'cabinet', 'low_voltage', 'cable', 'switch');
