-- 已提交采集事件的规则消费账本（判据与租约语义见 PG 侧同名迁移）。
--
-- SQLite 用毫秒整数保存时间，租约比较与 `RuleSql.nowExpr()` 保持同一单位；
-- `state` 仍只有 CLAIMED / COMPLETED 两态。部分索引在 sql.js 上可用。
CREATE TABLE IF NOT EXISTS iot_rule_event_consume (
    observed_event_id INTEGER NOT NULL,
    rule_version_id INTEGER NOT NULL,
    tenant_id INTEGER,
    device_node_id INTEGER,
    state TEXT NOT NULL CHECK (state IN ('CLAIMED', 'COMPLETED')),
    claim_token TEXT,
    lease_until INTEGER,
    consumed_at INTEGER,
    updated_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    PRIMARY KEY (observed_event_id, rule_version_id)
);
CREATE INDEX IF NOT EXISTS idx_iot_rule_event_consume_lease
    ON iot_rule_event_consume (lease_until) WHERE state = 'CLAIMED';
CREATE INDEX IF NOT EXISTS idx_iot_rule_event_consume_time
    ON iot_rule_event_consume (consumed_at) WHERE state = 'COMPLETED';
