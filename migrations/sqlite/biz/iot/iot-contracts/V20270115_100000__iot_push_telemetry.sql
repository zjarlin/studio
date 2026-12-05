-- 推送接入（MQTT 原始帧）的遥测落点：补 SQLite 侧缺失的 iot_telemetry /
-- iot_telemetry_latest。
--
-- 为什么需要这条迁移：PostgreSQL 从 V20260915_100000__device_collection_timeseries
-- 起就有这两张表（按 sampled_at 月分区），而 SQLite 基线
-- （V20260927_010000__iot_baseline / V20260927_020000__iot_assembly）从来没有建过。
-- 旧 JVM 的 InboundThingModelIngestionService 对 SQLite 也走同一个 INSERT，说明
-- 桌面端这条链路本来就是坏的（表不存在会直接抛 SQL 错误）；TS 推送接入选了同一
-- 契约，必须把表补齐，否则单机版一收到 MQTT 报文就整包失败。
--
-- 列与 PG 版本一一对应；SQLite 没有分区，历史表就是普通表。`value` / `raw_value`
-- 在 PG 是 JSONB、这里是 TEXT，写入侧统一传 JSON 原文。
CREATE TABLE IF NOT EXISTS iot_telemetry (
    sampled_at TIMESTAMP NOT NULL,
    binding_id INTEGER NOT NULL,
    tenant_id INTEGER,
    device_id INTEGER NOT NULL,
    identifier TEXT NOT NULL,
    value TEXT,
    raw_value TEXT,
    quality TEXT NOT NULL,
    error TEXT,
    received_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    PRIMARY KEY (sampled_at, binding_id, identifier)
);

CREATE INDEX IF NOT EXISTS idx_iot_telemetry_device_time
    ON iot_telemetry (tenant_id, device_id, identifier, sampled_at DESC);
CREATE INDEX IF NOT EXISTS idx_iot_telemetry_binding_time
    ON iot_telemetry (binding_id, sampled_at DESC);

CREATE TABLE IF NOT EXISTS iot_telemetry_latest (
    binding_id INTEGER NOT NULL,
    tenant_id INTEGER,
    device_id INTEGER NOT NULL,
    identifier TEXT NOT NULL,
    sampled_at TIMESTAMP NOT NULL,
    value TEXT,
    raw_value TEXT,
    quality TEXT NOT NULL,
    error TEXT,
    PRIMARY KEY (binding_id, identifier)
);
