-- 告警通知策略：三层模型（检测 / 通知 / 自动化）中的通知层唯一事实来源。
-- 收件人、渠道、模板、重复间隔、静默与抑制只在本组表定义一次，
-- 检测规则与自动化动作不再各自持有这些参数。
-- 与 PostgreSQL 的 V20261119_100000__iot_notify_policy.sql 对应。

CREATE TABLE IF NOT EXISTS iot_notify_policy (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id BIGINT,
    name TEXT NOT NULL,
    description TEXT,
    status INTEGER NOT NULL DEFAULT 1,
    match_conditions JSONB NOT NULL DEFAULT '{}'::jsonb,
    effective_window JSONB,
    repeat_interval_seconds BIGINT,
    escalation_policy_id BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_iot_notify_policy_tenant
    ON iot_notify_policy (tenant_id, status);

-- 级别决定渠道组合：一项 = 一个级别 × 一个渠道 × 一个模板编码。
-- level 取值沿用 iot_alert_level 字典（1 提示 / 3 警告 / 5 错误）；
-- channel 取值沿用 iot_alert_receive_type 字典（1 短信 / 2 邮件 / 3 站内信 / 4 WebSocket）。
CREATE TABLE IF NOT EXISTS iot_notify_policy_channel (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id BIGINT,
    policy_id BIGINT NOT NULL,
    level INTEGER NOT NULL,
    channel INTEGER NOT NULL,
    template_code TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_iot_notify_policy_channel_policy
    ON iot_notify_policy_channel (policy_id, level);

-- 通知组：按角色/班组组织，成员可指定渠道与联系方式覆盖。
CREATE TABLE IF NOT EXISTS iot_notify_group (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id BIGINT,
    name TEXT NOT NULL,
    description TEXT,
    status INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_iot_notify_group_tenant
    ON iot_notify_group (tenant_id, status);

CREATE TABLE IF NOT EXISTS iot_notify_group_member (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id BIGINT,
    group_id BIGINT NOT NULL,
    member_type TEXT NOT NULL CHECK (member_type IN ('USER', 'ROLE')),
    member_id BIGINT NOT NULL,
    channel INTEGER,
    contact_override TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_iot_notify_group_member_group
    ON iot_notify_group_member (group_id);

-- 投递记录：每条通知的回执与重试依据，state 由 PENDING 推进到 SENT/FAILED。
CREATE TABLE IF NOT EXISTS iot_notify_delivery (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id BIGINT,
    event_id TEXT NOT NULL,
    policy_id BIGINT,
    channel INTEGER NOT NULL,
    recipient TEXT,
    message TEXT,
    repeat_interval_seconds BIGINT,
    state TEXT NOT NULL DEFAULT 'PENDING',
    attempts INTEGER NOT NULL DEFAULT 0,
    sent_at TIMESTAMPTZ,
    error TEXT,
    external_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_iot_notify_delivery_pending
    ON iot_notify_delivery (state, created_at);
CREATE INDEX IF NOT EXISTS idx_iot_notify_delivery_event
    ON iot_notify_delivery (event_id, channel);

-- 静默窗口：计划维护期间抑制通知但不改变告警状态；必须有结束时间。
CREATE TABLE IF NOT EXISTS iot_notify_silence (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id BIGINT,
    matcher JSONB NOT NULL DEFAULT '{}'::jsonb,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    reason TEXT NOT NULL,
    status INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_iot_notify_silence_active
    ON iot_notify_silence (tenant_id, starts_at, ends_at);

-- 抑制规则：上级告警（source）触发时压住下级告警（target）的通知。
CREATE TABLE IF NOT EXISTS iot_notify_inhibit (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id BIGINT,
    source_matcher JSONB NOT NULL DEFAULT '{}'::jsonb,
    target_matcher JSONB NOT NULL DEFAULT '{}'::jsonb,
    equal_labels JSONB NOT NULL DEFAULT '[]'::jsonb,
    status INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_iot_notify_inhibit_tenant
    ON iot_notify_inhibit (tenant_id, status);
