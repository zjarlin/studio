-- =====================================================================
-- Modbus TCP 协议测试数据
--
-- 参考 apps/tianjin/.../protocol/modbus/README.md 中的设备配置示例：
--   - 设备 config: {"modbus":{"host":"192.168.1.100","port":502,"unitId":1,"baseAddress":0}}
--   - 物模型 property_spec: {"type":"FLOAT","unit":"V","accessMode":"READ_ONLY","offset":0}
--
-- 数据流：ModbusTcpPollingJob 按 product.protocol.protocolType = 4 (Modbus)
-- 拉取设备，解析 config 中的 host/port/unitId/baseAddress，
-- 再按物模型 property_spec.offset 计算寄存器地址 address = baseAddress + offset。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 协议：Modbus TCP
-- ---------------------------------------------------------------------
INSERT INTO "iot_protocol" (
    "id",
    "name",
    "protocol_type",
    "protocol_key",
    "config",
    "deleted",
    "create_time",
    "update_time"
) VALUES (
    962000004000,
    'Modbus TCP 协议',
    4,
    'MODBUS_TCP',
    NULL,
    0,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO UPDATE SET
    "name" = EXCLUDED."name",
    "protocol_type" = EXCLUDED."protocol_type",
    "protocol_key" = EXCLUDED."protocol_key",
    "config" = EXCLUDED."config",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

-- ---------------------------------------------------------------------
-- 2. 产品：演示 Modbus 电力采集产品（绑定 Modbus 协议）
-- ---------------------------------------------------------------------
INSERT INTO "iot_product" (
    "id",
    "name",
    "product_key",
    "manufacturer",
    "model",
    "description",
    "protocol_id",
    "data_format",
    "net_type",
    "auth_type",
    "state",
    "type",
    "deleted",
    "create_time",
    "update_time"
) VALUES (
    962000004001,
    '演示 Modbus 电力采集产品',
    'DEMO_MODBUS_POWER',
    'Demo',
    'MODBUS-POWER-DEMO',
    '用于演示 Modbus TCP 协议接入的电力采集产品，含电压/电流/功率/电量等寄存器点位',
    962000004000,
    0,
    0,
    0,
    1,
    'DEVICE',
    0,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO UPDATE SET
    "name" = EXCLUDED."name",
    "product_key" = EXCLUDED."product_key",
    "manufacturer" = EXCLUDED."manufacturer",
    "model" = EXCLUDED."model",
    "description" = EXCLUDED."description",
    "protocol_id" = EXCLUDED."protocol_id",
    "data_format" = EXCLUDED."data_format",
    "net_type" = EXCLUDED."net_type",
    "auth_type" = EXCLUDED."auth_type",
    "state" = EXCLUDED."state",
    "type" = EXCLUDED."type",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

-- ---------------------------------------------------------------------
-- 3. 物模型：电力采集点位（含 Modbus offset 寄存器偏移）
--    FLOAT 占 2 个寄存器，故相邻点位 offset 间隔 2。
-- ---------------------------------------------------------------------
WITH thing_models(id, name, identifier, access_mode, data_type, unit, description, property_spec) AS (
    VALUES
        (962000004011, '电压',     'Voltage',      'READ_ONLY',  'FLOAT', 'V',   '实时采集的相电压',        '{"type":"FLOAT","unit":"V","accessMode":"READ_ONLY","offset":0}'),
        (962000004012, '电流',     'Current',      'READ_ONLY',  'FLOAT', 'A',   '实时采集的相电流',        '{"type":"FLOAT","unit":"A","accessMode":"READ_ONLY","offset":2}'),
        (962000004013, '有功功率', 'ActivePower',  'READ_ONLY',  'FLOAT', 'kW',  '实时采集的有功功率',      '{"type":"FLOAT","unit":"kW","accessMode":"READ_ONLY","offset":4}'),
        (962000004014, '累计电量', 'TotalEnergy',  'READ_ONLY',  'FLOAT', 'kWh', '累计计量总电量',          '{"type":"FLOAT","unit":"kWh","accessMode":"READ_ONLY","offset":6}'),
        (962000004015, '开关状态', 'SwitchStatus', 'READ_WRITE', 'BOOL',  NULL, '远程分合闸控制（线圈）',  '{"type":"BOOL","accessMode":"READ_WRITE","offset":8}')
)
INSERT INTO "iot_thing_model" (
    "id",
    "product_id",
    "name",
    "identifier",
    "type",
    "access_mode",
    "data_type",
    "unit",
    "description",
    "property_spec",
    "deleted",
    "create_time",
    "update_time"
)
SELECT
    id,
    962000004001,
    name,
    identifier,
    '1',
    access_mode,
    data_type,
    unit,
    description,
    property_spec,
    0,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM thing_models
ON CONFLICT ("id") DO UPDATE SET
    "product_id" = EXCLUDED."product_id",
    "name" = EXCLUDED."name",
    "identifier" = EXCLUDED."identifier",
    "type" = EXCLUDED."type",
    "access_mode" = EXCLUDED."access_mode",
    "data_type" = EXCLUDED."data_type",
    "unit" = EXCLUDED."unit",
    "description" = EXCLUDED."description",
    "property_spec" = EXCLUDED."property_spec",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

-- ---------------------------------------------------------------------
-- 4. 设备：3 台 Modbus TCP 设备（不同 baseAddress / host）
--    config.modbus.baseAddress 与物模型 offset 配合得到寄存器地址。
-- ---------------------------------------------------------------------
WITH devices(id, name, device_key, serial_number, industry_type, device_family, product_id, config) AS (
    VALUES
        (962000004101, '1#配电柜-Modbus', 'MODBUS-CABINET-01', 'MODBUS-CABINET-01', '电力', '配电柜', 962000004001,
            '{"modbus":{"host":"192.168.31.230","port":502,"unitId":1,"baseAddress":0}}'),
        (962000004102, '2#配电柜-Modbus', 'MODBUS-CABINET-02', 'MODBUS-CABINET-02', '电力', '配电柜', 962000004001,
            '{"modbus":{"host":"192.168.31.230","port":502,"unitId":1,"baseAddress":10}}')
)
INSERT INTO "iot_device" (
    "id",
    "name",
    "device_key",
    "serial_number",
    "industry_type",
    "device_family",
    "product_id",
    "config",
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
    product_id,
    config,
    1,
    0,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM devices
ON CONFLICT ("id") DO UPDATE SET
    "name" = EXCLUDED."name",
    "device_key" = EXCLUDED."device_key",
    "serial_number" = EXCLUDED."serial_number",
    "industry_type" = EXCLUDED."industry_type",
    "device_family" = EXCLUDED."device_family",
    "product_id" = EXCLUDED."product_id",
    "config" = EXCLUDED."config",
    "tenant_id" = EXCLUDED."tenant_id",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;
