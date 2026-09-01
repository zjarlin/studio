-- =====================================================================
-- S7 寻址结构迁移（增量）：数据区定位下沉到设备 config
--
-- 旧结构：物模型 property_spec / 服务 param_spec 携带完整 S7 地址
--   (s7Area / s7AreaNumber / s7ByteOffset / s7BitOffset)，
--   设备 config.s7 仅含连接参数 (ip/port/plcType)。
--
-- 新结构（与 Modbus offset + baseAddress 对称）：
--   - 物模型 property_spec / 服务 param_spec 仅保留相对偏移
--     (s7ByteOffset / s7BitOffset)；
--   - 设备 config.s7 新增数据区定位
--     (area / areaNumber / startByteOffset / dataLength)。
--   最终绝对地址 = config.startByteOffset + property/param.s7ByteOffset。
--
-- 本迁移仅 UPDATE 既有 S7 演示数据（id 962000005xxx），不改动表结构，
-- 幂等可重复执行。
-- =====================================================================

-- 1. 物模型属性：移除 s7Area/s7AreaNumber，仅保留相对 s7ByteOffset/s7BitOffset
UPDATE "iot_thing_model" SET "property_spec" = CASE "id"
    WHEN 962000005011 THEN '{"type":"FLOAT","unit":"V","accessMode":"READ_ONLY","s7ByteOffset":0}'
    WHEN 962000005012 THEN '{"type":"FLOAT","unit":"A","accessMode":"READ_ONLY","s7ByteOffset":4}'
    WHEN 962000005013 THEN '{"type":"FLOAT","unit":"kW","accessMode":"READ_ONLY","s7ByteOffset":8}'
    WHEN 962000005014 THEN '{"type":"FLOAT","unit":"kWh","accessMode":"READ_ONLY","s7ByteOffset":12}'
    WHEN 962000005015 THEN '{"type":"BOOL","accessMode":"READ_WRITE","s7ByteOffset":16,"s7BitOffset":0}'
END
WHERE "id" IN (962000005011, 962000005012, 962000005013, 962000005014, 962000005015);

-- 2. 设备 config：新增 area / areaNumber / startByteOffset / dataLength（数据区定位下沉到设备）
--    DB1 实际用到 0~23 字节（5×FLOAT 占 0-19，BOOL 占 16，set_power_limit FLOAT 占 20-23），dataLength 取 24。
UPDATE "iot_device" SET "config" = CASE "id"
    WHEN 962000005101 THEN '{"s7":{"ip":"192.168.1.30","port":102,"plcType":"S1200","area":"DB","areaNumber":1,"startByteOffset":0,"dataLength":24}}'
    WHEN 962000005102 THEN '{"s7":{"ip":"192.168.1.31","port":102,"plcType":"S1500","area":"DB","areaNumber":1,"startByteOffset":0,"dataLength":24}}'
END
WHERE "id" IN (962000005101, 962000005102);

-- 3. 物模型服务：移除 param_spec 中的 s7Area/s7AreaNumber，仅保留相对 s7ByteOffset/s7BitOffset
UPDATE "iot_thing_model" SET "service_spec" = CASE "id"
    WHEN 962000005021 THEN '{"callType":"async","inputParams":[{"identifier":"power_switch","name":"开关控制","dataType":"BOOL","s7ByteOffset":16,"s7BitOffset":0,"value":"1"}],"outputParams":[]}'
    WHEN 962000005022 THEN '{"callType":"async","inputParams":[{"identifier":"power_switch","name":"开关控制","dataType":"BOOL","s7ByteOffset":16,"s7BitOffset":0,"value":"0"}],"outputParams":[]}'
    WHEN 962000005023 THEN '{"callType":"async","inputParams":[{"identifier":"power_limit","name":"功率上限","dataType":"FLOAT","s7ByteOffset":20,"value":"50.0"}],"outputParams":[]}'
END
WHERE "id" IN (962000005021, 962000005022, 962000005023);
