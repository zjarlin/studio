-- 与 PostgreSQL 的 V20261118_110000__iot_alarm_event_outbox.sql 对应。
CREATE TABLE IF NOT EXISTS iot_alarm_event_outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER,
    event_type TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE INDEX IF NOT EXISTS idx_iot_alarm_event_outbox_tenant_id
    ON iot_alarm_event_outbox (tenant_id, id);
