-- 规则动作的执行结果落点。
-- 规则引擎本身不认识站内消息/工单系统的具体表，只写统一的待投递记录，
-- 由宿主按租户把 POPUP/NOTIFICATION 投递到站内消息、把 WORK_ORDER 接入工单流程。
CREATE TABLE IF NOT EXISTS iot_rule_notification (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id BIGINT,
    rule_code TEXT NOT NULL,
    episode_id TEXT,
    action_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('POPUP', 'NOTIFICATION')),
    recipient JSONB,
    message TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'PENDING',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_iot_rule_notification_pending
    ON iot_rule_notification (state, created_at);

CREATE TABLE IF NOT EXISTS iot_rule_work_order (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id BIGINT,
    rule_code TEXT NOT NULL,
    episode_id TEXT,
    action_id TEXT NOT NULL,
    device_id BIGINT,
    title TEXT NOT NULL,
    description TEXT,
    priority TEXT,
    state TEXT NOT NULL DEFAULT 'OPEN',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_iot_rule_work_order_open
    ON iot_rule_work_order (state, created_at);
