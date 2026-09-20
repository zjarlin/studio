-- =====================================================================
-- 西门子 S7 协议测试数据
--
-- 参考 apps/tianjin/.../protocol/s7/PowerS7Configuration 的设备配置示例：
--   - 设备 config: {"s7":{"ip":"192.168.1.30","port":102,"plcType":"S1200"}}
--   - 物模型 property_spec: {"type":"FLOAT","unit":"V","accessMode":"READ_ONLY",
--                            "s7Area":"DB","s7AreaNumber":1,"s7ByteOffset":0}
--
-- 数据流：S7TcpPollingJob 按 product.protocol.protocolType = 5 (S7) 拉取设备，
-- 解析 config 中的 ip/port/plcType，再按物模型 property_spec 的
-- s7Area/s7AreaNumber/s7ByteOffset/s7BitOffset 计算 S7 读地址（区域+编号.字节[.位]）。
-- FLOAT/INT32 占 4 字节，故相邻字节点位 s7ByteOffset 间隔 4。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 协议：S7（西门子）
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
    962000005000,
    '西门子 S7 协议',
    5,
    'S7',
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
-- 2. 产品：演示 S7 电力采集产品（绑定 S7 协议）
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
    "deleted",
    "create_time",
    "update_time"
) VALUES (
    962000005001,
    '演示 S7 电力采集产品',
    'DEMO_S7_POWER',
    'Demo',
    'S7-POWER-DEMO',
    '用于演示西门子 S7 协议接入的电力采集产品，含电压/电流/功率/电量等 DB 数据区点位',
    962000005000,
    0,
    2,
    0,
    1,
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
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;

-- ---------------------------------------------------------------------
-- 3. 物模型：电力采集点位（含 S7 数据区寻址）
--    FLOAT/INT32 占 4 字节，故相邻点位 s7ByteOffset 间隔 4；
--    BOOL 使用 s7BitOffset 指定位偏移。
-- ---------------------------------------------------------------------
WITH thing_models(id, name, identifier, access_mode, data_type, unit, description, property_spec) AS (
    VALUES
        (962000005011, '电压',     'Voltage',      'READ_ONLY',  'FLOAT', 'V',   '实时采集的相电压',
            '{"type":"FLOAT","unit":"V","accessMode":"READ_ONLY","s7Area":"DB","s7AreaNumber":1,"s7ByteOffset":0}'),
        (962000005012, '电流',     'Current',      'READ_ONLY',  'FLOAT', 'A',   '实时采集的相电流',
            '{"type":"FLOAT","unit":"A","accessMode":"READ_ONLY","s7Area":"DB","s7AreaNumber":1,"s7ByteOffset":4}'),
        (962000005013, '有功功率', 'ActivePower',  'READ_ONLY',  'FLOAT', 'kW',  '实时采集的有功功率',
            '{"type":"FLOAT","unit":"kW","accessMode":"READ_ONLY","s7Area":"DB","s7AreaNumber":1,"s7ByteOffset":8}'),
        (962000005014, '累计电量', 'TotalEnergy',  'READ_ONLY',  'FLOAT', 'kWh', '累计计量总电量',
            '{"type":"FLOAT","unit":"kWh","accessMode":"READ_ONLY","s7Area":"DB","s7AreaNumber":1,"s7ByteOffset":12}'),
        (962000005015, '开关状态', 'SwitchStatus', 'READ_WRITE', 'BOOL',  NULL,  '远程分合闸控制（位）',
            '{"type":"BOOL","accessMode":"READ_WRITE","s7Area":"DB","s7AreaNumber":1,"s7ByteOffset":16,"s7BitOffset":0}')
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
    962000005001,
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
-- 4. 设备：2 台 S7 设备（不同 ip / PLC 型号）
--    config.s7.ip/port/plcType 提供连接参数，端口默认 102。
-- ---------------------------------------------------------------------
WITH devices(id, name, device_key, serial_number, industry_type, device_family, product_id, config) AS (
    VALUES
        (962000005101, '1#配电柜-S7', 'S7-CABINET-01', 'S7-CABINET-01', '电力', '配电柜', 962000005001,
            '{"s7":{"ip":"192.168.1.30","port":102,"plcType":"S1200"}}'),
        (962000005102, '2#配电柜-S7', 'S7-CABINET-02', 'S7-CABINET-02', '电力', '配电柜', 962000005001,
            '{"s7":{"ip":"192.168.1.31","port":102,"plcType":"S1500"}}')
)
INSERT INTO "iot_device" (
    "id",
    "name",
    "device_key",
    "serial_number",
    "industry_type",
    "product_id",
    "config",
    "tenant_id",
    "status",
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
    product_id,
    config,
    1,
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
    "product_id" = EXCLUDED."product_id",
    "config" = EXCLUDED."config",
    "tenant_id" = EXCLUDED."tenant_id",
    "status" = EXCLUDED."status",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;
