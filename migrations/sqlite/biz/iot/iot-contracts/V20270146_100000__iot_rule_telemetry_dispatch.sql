-- 遥测批次的持久规则派发头与版本级消费账本（语义见 PG 侧同名迁移）。
--
-- SQLite 用毫秒整数保存时间，JSON 快照以 TEXT 保存。父行被清理时由显式删除
-- 或测试夹具一并处理；SQLite 默认不启用外键，不能把级联当成唯一清理路径。
CREATE TABLE IF NOT EXISTS iot_rule_telemetry_dispatch (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_node_id INTEGER NOT NULL,
    device_id INTEGER,
    tenant_id INTEGER,
    identifiers TEXT NOT NULL,
    samples TEXT,
    at_millis INTEGER NOT NULL,
    claim_token TEXT,
    lease_until INTEGER,
    dispatched_at INTEGER,
    created_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE INDEX IF NOT EXISTS idx_iot_rule_telemetry_dispatch_pending
    ON iot_rule_telemetry_dispatch(id) WHERE dispatched_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_iot_rule_telemetry_dispatch_lease
    ON iot_rule_telemetry_dispatch(lease_until) WHERE dispatched_at IS NULL;

CREATE TABLE IF NOT EXISTS iot_rule_telemetry_dispatch_consume (
    dispatch_id INTEGER NOT NULL,
    rule_version_id INTEGER NOT NULL,
    tenant_id INTEGER,
    device_node_id INTEGER,
    state TEXT NOT NULL CHECK (state IN ('CLAIMED', 'COMPLETED')),
    claim_token TEXT,
    lease_until INTEGER,
    consumed_at INTEGER,
    updated_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    PRIMARY KEY (dispatch_id, rule_version_id)
);
CREATE INDEX IF NOT EXISTS idx_iot_rule_telemetry_dispatch_consume_lease
    ON iot_rule_telemetry_dispatch_consume (lease_until) WHERE state = 'CLAIMED';
CREATE INDEX IF NOT EXISTS idx_iot_rule_telemetry_dispatch_consume_time
    ON iot_rule_telemetry_dispatch_consume (consumed_at) WHERE state = 'COMPLETED';
