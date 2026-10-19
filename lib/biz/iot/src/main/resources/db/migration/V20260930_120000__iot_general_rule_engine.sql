CREATE TABLE IF NOT EXISTS iot_rule_definition (
    id BIGINT PRIMARY KEY,
    rule_code TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    status TEXT NOT NULL,
    draft_version BIGINT NOT NULL DEFAULT 1,
    draft_dsl JSONB NOT NULL,
    validation JSONB,
    published_version BIGINT,
    tenant_id BIGINT,
    creator BIGINT,
    updater BIGINT,
    deleted BIGINT NOT NULL DEFAULT 0,
    create_time TIMESTAMPTZ NOT NULL DEFAULT now(),
    update_time TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_iot_rule_definition_code
    ON iot_rule_definition(tenant_id, rule_code) WHERE deleted=0;
CREATE INDEX IF NOT EXISTS idx_iot_rule_definition_status
    ON iot_rule_definition(tenant_id, status, update_time DESC);

CREATE TABLE IF NOT EXISTS iot_rule_version (
    id BIGINT PRIMARY KEY,
    rule_id BIGINT NOT NULL REFERENCES iot_rule_definition(id),
    version BIGINT NOT NULL,
    rule_code TEXT NOT NULL,
    name TEXT NOT NULL,
    dsl JSONB NOT NULL,
    compiled JSONB NOT NULL,
    published_by BIGINT,
    published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    tenant_id BIGINT,
    UNIQUE(rule_id, version)
);
CREATE INDEX IF NOT EXISTS idx_iot_rule_version_published
    ON iot_rule_version(tenant_id, published_at DESC);

CREATE TABLE IF NOT EXISTS iot_rule_episode (
    id BIGINT PRIMARY KEY,
    rule_version_id BIGINT NOT NULL REFERENCES iot_rule_version(id),
    scope_object_id TEXT NOT NULL,
    scope_object_name TEXT NOT NULL,
    state TEXT NOT NULL,
    started_at TIMESTAMPTZ NOT NULL,
    last_evaluated_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ,
    end_reason TEXT,
    match_ratio DOUBLE PRECISION,
    matched_count BIGINT,
    total_count BIGINT,
    tenant_id BIGINT,
    UNIQUE(rule_version_id, scope_object_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uk_iot_rule_episode_active
    ON iot_rule_episode(rule_version_id, scope_object_id) WHERE state='ACTIVE';
CREATE INDEX IF NOT EXISTS idx_iot_rule_episode_scope
    ON iot_rule_episode(tenant_id, state, last_evaluated_at DESC);

CREATE TABLE IF NOT EXISTS iot_rule_execution (
    id BIGINT PRIMARY KEY,
    rule_version_id BIGINT NOT NULL REFERENCES iot_rule_version(id),
    episode_id BIGINT,
    trigger_mode TEXT NOT NULL,
    matched BOOLEAN NOT NULL,
    evaluated_at TIMESTAMPTZ NOT NULL,
    duration_millis BIGINT NOT NULL,
    root_object_id TEXT NOT NULL,
    root_object_name TEXT NOT NULL,
    facts JSONB NOT NULL,
    evidence JSONB NOT NULL,
    action_results JSONB NOT NULL,
    tenant_id BIGINT
);
CREATE INDEX IF NOT EXISTS idx_iot_rule_execution_version
    ON iot_rule_execution(rule_version_id, evaluated_at DESC);
CREATE INDEX IF NOT EXISTS idx_iot_rule_execution_episode
    ON iot_rule_execution(episode_id, evaluated_at DESC);

CREATE OR REPLACE FUNCTION iot_rule_version_immutable() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Published rule versions are immutable; publish a new version instead';
END;
$$;
DROP TRIGGER IF EXISTS trg_iot_rule_version_immutable ON iot_rule_version;
CREATE TRIGGER trg_iot_rule_version_immutable BEFORE UPDATE OR DELETE ON iot_rule_version
    FOR EACH ROW EXECUTE FUNCTION iot_rule_version_immutable();

COMMENT ON TABLE iot_rule_definition IS '通用规则草稿与发布指针';
COMMENT ON TABLE iot_rule_version IS '已发布不可变规则版本及编译产物';
COMMENT ON TABLE iot_rule_episode IS '按规则版本和根业务对象维护的触发周期';
COMMENT ON TABLE iot_rule_execution IS '规则评估证据、事实快照与动作结果';
