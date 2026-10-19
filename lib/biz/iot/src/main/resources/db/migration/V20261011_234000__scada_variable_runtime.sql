-- 后台运行由项目显式启用；租约和修订阻止重复或过期结果提交。
ALTER TABLE iot_scada_state ADD COLUMN enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE iot_scada_state ADD COLUMN interval_millis BIGINT NOT NULL DEFAULT 1000;
ALTER TABLE iot_scada_state ADD COLUMN history_enabled BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE iot_scada_state ADD COLUMN retention_days INTEGER NOT NULL DEFAULT 30;
ALTER TABLE iot_scada_state ADD COLUMN next_run_at BIGINT NOT NULL DEFAULT 0;
ALTER TABLE iot_scada_state ADD COLUMN run_token VARCHAR(36);
ALTER TABLE iot_scada_state ADD COLUMN lease_until BIGINT NOT NULL DEFAULT 0;
ALTER TABLE iot_scada_state ADD COLUMN last_run_at BIGINT;
ALTER TABLE iot_scada_state ADD COLUMN last_error TEXT;
CREATE INDEX idx_scada_runtime_due ON iot_scada_state(enabled,next_run_at,lease_until);

CREATE TABLE iot_scada_variable_latest (
    asset_id BIGINT PRIMARY KEY REFERENCES iot_scada_asset(id),
    project_id BIGINT NOT NULL,
    tenant_id BIGINT NOT NULL,
    configuration_revision BIGINT NOT NULL,
    sampled_at BIGINT,
    recorded_at BIGINT NOT NULL,
    value JSONB,
    quality VARCHAR(32) NOT NULL,
    error TEXT
);
CREATE INDEX idx_scada_latest_project ON iot_scada_variable_latest(project_id,tenant_id);

CREATE TABLE iot_scada_variable_history (
    id BIGINT PRIMARY KEY,
    asset_id BIGINT NOT NULL REFERENCES iot_scada_asset(id),
    project_id BIGINT NOT NULL,
    tenant_id BIGINT NOT NULL,
    configuration_revision BIGINT NOT NULL,
    sampled_at BIGINT,
    recorded_at BIGINT NOT NULL,
    value JSONB,
    quality VARCHAR(32) NOT NULL,
    error TEXT
);
CREATE INDEX idx_scada_history_asset_time ON iot_scada_variable_history(asset_id,recorded_at,id);
CREATE INDEX idx_scada_history_retention ON iot_scada_variable_history(project_id,tenant_id,recorded_at);
