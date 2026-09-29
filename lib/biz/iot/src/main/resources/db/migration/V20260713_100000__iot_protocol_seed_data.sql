-- =====================================================================
-- IoT 协议基础数据
--
-- /iot/protocol/simple-list 依赖 iot_protocol 表；这里补齐通用接入协议
-- 和当前内置驱动暴露的协议解析码，便于产品绑定时能看到所有协议。
-- =====================================================================

WITH protocols(id, name, protocol_type, protocol_key, config) AS (
    VALUES
        (962000003001, '自定义协议', 0, 'CUSTOM', NULL),
        (962000003002, 'MQTT 通用协议', 1, 'MQTT', NULL),
        (962000003003, 'HTTP 通用协议', 2, 'HTTP', NULL),
        (962000003004, 'TCP 通用协议', 3, 'TCP', NULL),
        (962000004000, 'Modbus TCP 协议', 4, 'MODBUS_TCP', NULL),
        (962000003101, 'WVP 视频平台协议', 2, 'WVP', NULL),
        (962000003201, '天翼物联-可燃气体协议', 2, 'TYY_KERAN', NULL),
        (962000003202, '天翼物联-烟感协议', 2, 'TYY_YANGAN', NULL),
        (962000003203, '天翼物联-声光报警器协议', 2, 'TYY_SGBJQ', NULL),
        (962000003204, '天翼物联-手动报警器协议', 2, 'TYY_SDBJQ', NULL),
        (962000003205, '天翼物联-红外水表协议', 2, 'TYY_HYSB', NULL),
        (962000003206, '天翼物联-视频烟感协议', 2, 'TYY_SPYG', NULL),
        (962000003207, '云海摄像头协议', 2, 'YHSXT', NULL),
        (962000003208, '智能分析盒子协议', 2, 'ZNFXHZ', NULL),
        (962000003301, '四信网关协议', 1, 'SIXIN_WG', NULL),
        (962000003302, '四信电力网关协议', 1, 'SIXIN_WG_DIANLI', NULL),
        (962000003401, '锐谷网关协议', 1, 'RUIGU_WG', NULL),
        (962000003402, '锐谷电力网关协议', 1, 'RUIGU_WG_DIANLI', NULL),
        (962000003501, '讯饶网关协议', 1, 'XUNRAO_WG1', NULL),
        (962000003502, '讯饶空开协议', 1, 'XUNRAO_WG1_KK', NULL),
        (962000003601, '钡铼网关协议', 1, 'BEILAI_WG', NULL),
        (962000003602, '钡铼电力网关协议', 1, 'BEILAI_WG_DIANLI', NULL),
        (962000003701, '鼎硕电表协议', 1, 'DINGSHUO_DB', NULL),
        (962000003702, '鼎硕水表协议', 1, 'DINGSHUO_SB', NULL),
        (962000003801, '慧消传输协议', 3, 'HXCS_WG', NULL),
        (962000003901, '榕树网关协议', 3, 'RONGSHU_WG', NULL),
        (962000003902, '海湾消防主机协议', 3, 'HW_XFZJ', NULL)
)
INSERT INTO "iot_protocol" (
    "id",
    "name",
    "protocol_type",
    "protocol_key",
    "config",
    "deleted",
    "create_time",
    "update_time"
)
SELECT
    id,
    name,
    protocol_type,
    protocol_key,
    config,
    0,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM protocols
ON CONFLICT ("id") DO UPDATE SET
    "name" = EXCLUDED."name",
    "protocol_type" = EXCLUDED."protocol_type",
    "protocol_key" = EXCLUDED."protocol_key",
    "config" = EXCLUDED."config",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;
