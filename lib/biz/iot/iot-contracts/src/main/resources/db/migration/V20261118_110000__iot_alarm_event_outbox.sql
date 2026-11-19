-- 告警事件可靠通道：进程内 SharedFlow 只在单副本内有效，
-- 多副本部署时其它节点产生的告警推不到本节点连接的客户端。
-- 业务告警写库提交后由发布端写本表，WebSocket 按 id 递增补发。
CREATE TABLE IF NOT EXISTS iot_alarm_event_outbox (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id BIGINT,
    event_type TEXT NOT NULL,
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_iot_alarm_event_outbox_tenant_id
    ON iot_alarm_event_outbox (tenant_id, id);
