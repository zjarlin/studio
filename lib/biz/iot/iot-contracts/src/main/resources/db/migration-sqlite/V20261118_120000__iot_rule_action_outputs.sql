-- 与 PostgreSQL 的 V20261118_120000__iot_rule_action_outputs.sql 对应。
CREATE TABLE IF NOT EXISTS iot_rule_notification (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER,
    rule_code TEXT NOT NULL,
    episode_id TEXT,
    action_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('POPUP', 'NOTIFICATION')),
    recipient TEXT,
    message TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'PENDING',
    created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE INDEX IF NOT EXISTS idx_iot_rule_notification_pending
    ON iot_rule_notification (state, created_at);

CREATE TABLE IF NOT EXISTS iot_rule_work_order (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER,
    rule_code TEXT NOT NULL,
    episode_id TEXT,
    action_id TEXT NOT NULL,
    device_id INTEGER,
    title TEXT NOT NULL,
    description TEXT,
    priority TEXT,
    state TEXT NOT NULL DEFAULT 'OPEN',
    created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE INDEX IF NOT EXISTS idx_iot_rule_work_order_open
    ON iot_rule_work_order (state, created_at);
