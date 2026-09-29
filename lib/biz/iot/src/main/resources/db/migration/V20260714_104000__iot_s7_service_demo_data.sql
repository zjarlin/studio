-- =====================================================================
-- 物模型服务数据：S7 电力产品开机/关机/设定命令下发
--
-- 产品 962000005001（演示 S7 电力采集产品）已有属性物模型，
-- 其中 SwitchStatus（开关状态，BOOL，property_spec.s7Area="DB"、
-- s7AreaNumber=1、s7ByteOffset=16、s7BitOffset=0）即为远程分合闸控制点；
-- 另设功率上限设定点（FLOAT，DB1.20.0）。
--
-- 命令下发链路（DeviceCommandService.invokeS7Command / writeS7Param）：
--   listServices(productId, [identifier])
--     → iot_thing_model WHERE product_id=? AND type='3'(SERVICE) AND identifier IN (?)
--     → 读 service_spec.inputParams，逐参数写 S7 地址
--     → 写地址 = area + areaNumber + byteOffset[+ bitOffset]
--     → dataType=BOOL → writeBoolean；FLOAT → writeFloat32；其余 → writeInt32
--
-- 此处新增 3 个 SERVICE 类型物模型，复用属性控制点地址：
--   - power_on       (开机)：固定写 BOOL "1"  → DB1.16.0
--   - power_off      (关机)：固定写 BOOL "0"  → DB1.16.0
--   - set_power_limit(功率上限设定)：固定写 FLOAT "50.0" → DB1.20.0
-- 调用方直接按 serviceIdentifier 调用，无需传运行时 inputParams。
-- =====================================================================

WITH svcs(id, name, identifier, description, service_spec) AS (
    VALUES
        (962000005021, '开机', 'power_on', '远程开机控制，写 DB1.16.0 位置 1',
         '{"callType":"async","inputParams":[{"identifier":"power_switch","name":"开关控制","dataType":"BOOL","s7Area":"DB","s7AreaNumber":1,"s7ByteOffset":16,"s7BitOffset":0,"value":"1"}],"outputParams":[]}'),
        (962000005022, '关机', 'power_off', '远程关机控制，写 DB1.16.0 位置 0',
         '{"callType":"async","inputParams":[{"identifier":"power_switch","name":"开关控制","dataType":"BOOL","s7Area":"DB","s7AreaNumber":1,"s7ByteOffset":16,"s7BitOffset":0,"value":"0"}],"outputParams":[]}'),
        (962000005023, '功率上限设定', 'set_power_limit', '远程设定功率上限，写 DB1.20.0 浮点值 50.0',
         '{"callType":"async","inputParams":[{"identifier":"power_limit","name":"功率上限","dataType":"FLOAT","s7Area":"DB","s7AreaNumber":1,"s7ByteOffset":20,"value":"50.0"}],"outputParams":[]}')
)
INSERT INTO "iot_thing_model" (
    "id",
    "product_id",
    "name",
    "identifier",
    "type",
    "description",
    "service_spec",
    "deleted",
    "create_time",
    "update_time"
)
SELECT
    id,
    962000005001,
    name,
    identifier,
    '3',
    description,
    service_spec,
    0,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM svcs
ON CONFLICT ("id") DO UPDATE SET
    "name" = EXCLUDED."name",
    "identifier" = EXCLUDED."identifier",
    "type" = EXCLUDED."type",
    "description" = EXCLUDED."description",
    "service_spec" = EXCLUDED."service_spec",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;
