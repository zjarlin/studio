DELETE FROM "iot_device_relation"
WHERE "id" BETWEEN 962000002000 AND 962000002099
   OR "from_device_id" BETWEEN 962000001000 AND 962000001199
   OR "to_device_id" BETWEEN 962000001000 AND 962000001199;

DELETE FROM "iot_device"
WHERE "id" BETWEEN 962000001000 AND 962000001199
   OR "device_key" IN ('GLASS-CABINET-MAIN', 'GLASS-CABLE-TEMPERING', 'GLASS-CABLE-AUX', 'GLASS-SWITCH-TEMPERING', 'GLASS-SWITCH-PRE', 'GLASS-SWITCH-AUX', 'GLASS-TEMP-FURNACE-01', 'GLASS-TEMP-FURNACE-02', 'GLASS-WASHER-01', 'GLASS-DRYER-01', 'GLASS-AIR-COMP-A');

WITH devices(id, name, device_key, serial_number, industry_type, device_type, tenant_id) AS (
    VALUES
        (962000001001, '玻璃产线总换电柜', 'GLASS-CABINET-MAIN', 'GLASS-CABINET-MAIN', '玻璃制造', '配电柜', 1, 1),
        (962000001011, '钢化炉高负载电缆', 'GLASS-CABLE-TEMPERING', 'GLASS-CABLE-TEMPERING', '玻璃制造', '电缆', 1, 1),
        (962000001012, '前处理公辅电缆', 'GLASS-CABLE-AUX', 'GLASS-CABLE-AUX', '玻璃制造', '电缆', 1, 1),
        (962000001021, '钢化炉共用刀闸', 'GLASS-SWITCH-TEMPERING', 'GLASS-SWITCH-TEMPERING', '玻璃制造', '刀闸', 1, 1),
        (962000001022, '前处理共用刀闸', 'GLASS-SWITCH-PRE', 'GLASS-SWITCH-PRE', '玻璃制造', '刀闸', 1, 1),
        (962000001023, '公辅设备刀闸', 'GLASS-SWITCH-AUX', 'GLASS-SWITCH-AUX', '玻璃制造', '刀闸', 1, 1),
        (962000001101, '1#钢化炉', 'GLASS-TEMP-FURNACE-01', 'GLASS-TEMP-FURNACE-01', '玻璃制造', '钢化炉', 1, 1),
        (962000001102, '2#钢化炉', 'GLASS-TEMP-FURNACE-02', 'GLASS-TEMP-FURNACE-02', '玻璃制造', '钢化炉', 1, 1),
        (962000001103, '玻璃清洗机', 'GLASS-WASHER-01', 'GLASS-WASHER-01', '玻璃制造', '清洗机', 1, 1),
        (962000001104, '玻璃干燥机', 'GLASS-DRYER-01', 'GLASS-DRYER-01', '玻璃制造', '干燥机', 1, 1),
        (962000001105, '空压机 A', 'GLASS-AIR-COMP-A', 'GLASS-AIR-COMP-A', '玻璃制造', '空压机', 1, 1)
)
INSERT INTO "iot_device" (
    "id",
    "name",
    "device_key",
    "serial_number",
    "industry_type",
    "device_type",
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
    device_type,
    tenant_id,
    0,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM devices
ON CONFLICT ("id") DO UPDATE SET
    "name" = EXCLUDED."name",
    "device_key" = EXCLUDED."device_key",
    "serial_number" = EXCLUDED."serial_number",
    "industry_type" = EXCLUDED."industry_type",
    "device_type" = EXCLUDED."device_type",
    "tenant_id" = EXCLUDED."tenant_id",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

WITH relations(id, from_device_id, to_device_id) AS (
    VALUES
        (962000002001, 962000001001, 962000001011),
        (962000002002, 962000001001, 962000001012),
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
    '玻璃制造拓扑演示关系',
    0,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM relations
ON CONFLICT ("id") DO UPDATE SET
    "from_device_id" = EXCLUDED."from_device_id",
    "to_device_id" = EXCLUDED."to_device_id",
    "relation" = EXCLUDED."relation",
    "remark" = EXCLUDED."remark",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;
