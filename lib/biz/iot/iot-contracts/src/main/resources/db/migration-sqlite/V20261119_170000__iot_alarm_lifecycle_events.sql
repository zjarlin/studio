-- 与 PostgreSQL 的 V20261119_170000__iot_alarm_lifecycle_events.sql 对应。
CREATE TABLE IF NOT EXISTS iot_alarm_lifecycle_event (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id BIGINT,
    alarm_id INTEGER NOT NULL,
    event_type TEXT NOT NULL,
    from_state TEXT,
    to_state TEXT NOT NULL,
    actor_id INTEGER,
    note TEXT,
    occurred_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_iot_alarm_lifecycle_event_alarm
    ON iot_alarm_lifecycle_event (alarm_id, occurred_at);
