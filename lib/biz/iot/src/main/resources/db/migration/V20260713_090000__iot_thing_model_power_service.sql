-- =====================================================================
-- 物模型服务数据：Modbus 电力产品开机/关机命令下发
--
-- 产品 962000004001（演示 Modbus 电力采集产品）已有属性物模型，
-- 其中 SwitchStatus（开关状态，BOOL 线圈，property_spec.offset=8）
-- 即为远程分合闸控制点。
--
-- 命令下发链路（DeviceCommandService）：
--   listServices(productId, [identifier])
--     → iot_thing_model WHERE product_id=? AND type='3'(SERVICE) AND identifier IN (?)
--     → 读 service_spec.inputParams，逐参数写寄存器
--     → address = baseAddress + param.offset；dataType=BOOL → FC05 写线圈
--
-- 此处新增两个 SERVICE 类型物模型，写同一个线圈 offset=8：
--   - power_on  (开机)：固定写值 "1"
--   - power_off (关机)：固定写值 "0"
-- 调用方直接按 serviceIdentifier 调用，无需传运行时 inputParams。
-- =====================================================================

WITH svcs(id, name, identifier, description, service_spec) AS (
    VALUES
        (962000004021, '开机', 'power_on', '远程开机控制，写线圈 offset=8 置 1',
         '{"callType":"async","inputParams":[{"identifier":"power_switch","name":"开关控制","dataType":"BOOL","offset":8,"value":"1"}],"outputParams":[]}'),
        (962000004022, '关机', 'power_off', '远程关机控制，写线圈 offset=8 置 0',
         '{"callType":"async","inputParams":[{"identifier":"power_switch","name":"开关控制","dataType":"BOOL","offset":8,"value":"0"}],"outputParams":[]}')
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
    962000004001,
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
