-- 与 PostgreSQL 的 V20261119_100000__iot_notify_policy.sql 对应。
-- JSONB 列在 SQLite 用 TEXT；TIMESTAMPTZ 用 unixepoch 毫秒（与 iot_rule_action_outputs 一致）。

CREATE TABLE IF NOT EXISTS iot_notify_policy (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER,
    name TEXT NOT NULL,
    description TEXT,
    status INTEGER NOT NULL DEFAULT 1,
    match_conditions TEXT NOT NULL DEFAULT '{}',
    effective_window TEXT,
    repeat_interval_seconds INTEGER,
    escalation_policy_id INTEGER,
    created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    updated_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE INDEX IF NOT EXISTS idx_iot_notify_policy_tenant
    ON iot_notify_policy (tenant_id, status);

CREATE TABLE IF NOT EXISTS iot_notify_policy_channel (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER,
    policy_id INTEGER NOT NULL,
    level INTEGER NOT NULL,
    channel INTEGER NOT NULL,
    template_code TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE INDEX IF NOT EXISTS idx_iot_notify_policy_channel_policy
    ON iot_notify_policy_channel (policy_id, level);

CREATE TABLE IF NOT EXISTS iot_notify_group (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER,
    name TEXT NOT NULL,
    description TEXT,
    status INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    updated_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE INDEX IF NOT EXISTS idx_iot_notify_group_tenant
    ON iot_notify_group (tenant_id, status);

CREATE TABLE IF NOT EXISTS iot_notify_group_member (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER,
    group_id INTEGER NOT NULL,
    member_type TEXT NOT NULL CHECK (member_type IN ('USER', 'ROLE')),
    member_id INTEGER NOT NULL,
    channel INTEGER,
    contact_override TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE INDEX IF NOT EXISTS idx_iot_notify_group_member_group
    ON iot_notify_group_member (group_id);

CREATE TABLE IF NOT EXISTS iot_notify_delivery (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER,
    event_id TEXT NOT NULL,
    policy_id INTEGER,
    channel INTEGER NOT NULL,
    recipient TEXT,
    message TEXT,
    repeat_interval_seconds INTEGER,
    state TEXT NOT NULL DEFAULT 'PENDING',
    attempts INTEGER NOT NULL DEFAULT 0,
    sent_at TIMESTAMP,
    error TEXT,
    external_id TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE INDEX IF NOT EXISTS idx_iot_notify_delivery_pending
    ON iot_notify_delivery (state, created_at);
CREATE INDEX IF NOT EXISTS idx_iot_notify_delivery_event
    ON iot_notify_delivery (event_id, channel);

CREATE TABLE IF NOT EXISTS iot_notify_silence (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER,
    matcher TEXT NOT NULL DEFAULT '{}',
    starts_at TIMESTAMP NOT NULL,
    ends_at TIMESTAMP NOT NULL,
    reason TEXT NOT NULL,
    status INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE INDEX IF NOT EXISTS idx_iot_notify_silence_active
    ON iot_notify_silence (tenant_id, starts_at, ends_at);

CREATE TABLE IF NOT EXISTS iot_notify_inhibit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER,
    source_matcher TEXT NOT NULL DEFAULT '{}',
    target_matcher TEXT NOT NULL DEFAULT '{}',
    equal_labels TEXT NOT NULL DEFAULT '[]',
    status INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE INDEX IF NOT EXISTS idx_iot_notify_inhibit_tenant
    ON iot_notify_inhibit (tenant_id, status);
