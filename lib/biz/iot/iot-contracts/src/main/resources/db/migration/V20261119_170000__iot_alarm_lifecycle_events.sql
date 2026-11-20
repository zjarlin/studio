-- 告警生命周期事件轨迹：记录每次状态转换，供告警记录页审计与复查。
-- 与 V20261119_110000 的 lifecycle_state 字段配套；不改既有告警表结构。
CREATE TABLE IF NOT EXISTS iot_alarm_lifecycle_event (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id BIGINT,
    alarm_id BIGINT NOT NULL,
    event_type TEXT NOT NULL,
    from_state TEXT,
    to_state TEXT NOT NULL,
    actor_id BIGINT,
    note TEXT,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_iot_alarm_lifecycle_event_alarm
    ON iot_alarm_lifecycle_event (alarm_id, occurred_at);
