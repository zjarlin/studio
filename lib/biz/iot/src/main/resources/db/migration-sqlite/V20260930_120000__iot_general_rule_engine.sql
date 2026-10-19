CREATE TABLE iot_rule_definition (
    id INTEGER PRIMARY KEY,
    rule_code TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    status TEXT NOT NULL,
    draft_version INTEGER NOT NULL DEFAULT 1,
    draft_dsl TEXT NOT NULL CHECK(json_valid(draft_dsl)),
    validation TEXT CHECK(validation IS NULL OR json_valid(validation)),
    published_version INTEGER,
    tenant_id INTEGER,
    creator INTEGER,
    updater INTEGER,
    deleted INTEGER NOT NULL DEFAULT 0,
    create_time TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    update_time TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000)
);
CREATE UNIQUE INDEX uk_iot_rule_definition_code
    ON iot_rule_definition(tenant_id, rule_code) WHERE deleted=0;
CREATE INDEX idx_iot_rule_definition_status
    ON iot_rule_definition(tenant_id, status, update_time DESC);

CREATE TABLE iot_rule_version (
    id INTEGER PRIMARY KEY,
    rule_id INTEGER NOT NULL REFERENCES iot_rule_definition(id),
    version INTEGER NOT NULL,
    rule_code TEXT NOT NULL,
    name TEXT NOT NULL,
    dsl TEXT NOT NULL CHECK(json_valid(dsl)),
    compiled TEXT NOT NULL CHECK(json_valid(compiled)),
    published_by INTEGER,
    published_at TIMESTAMP NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    tenant_id INTEGER,
    UNIQUE(rule_id, version)
);
CREATE INDEX idx_iot_rule_version_published
    ON iot_rule_version(tenant_id, published_at DESC);
CREATE TRIGGER trg_iot_rule_version_no_update BEFORE UPDATE ON iot_rule_version
BEGIN SELECT RAISE(ABORT,'Published rule versions are immutable'); END;
CREATE TRIGGER trg_iot_rule_version_no_delete BEFORE DELETE ON iot_rule_version
BEGIN SELECT RAISE(ABORT,'Published rule versions are immutable'); END;

CREATE TABLE iot_rule_episode (
    id INTEGER PRIMARY KEY,
    rule_version_id INTEGER NOT NULL REFERENCES iot_rule_version(id),
    scope_object_id TEXT NOT NULL,
    scope_object_name TEXT NOT NULL,
    state TEXT NOT NULL,
    started_at TIMESTAMP NOT NULL,
    last_evaluated_at TIMESTAMP NOT NULL,
    ended_at TIMESTAMP,
    end_reason TEXT,
    match_ratio REAL,
    matched_count INTEGER,
    total_count INTEGER,
    tenant_id INTEGER,
    UNIQUE(rule_version_id, scope_object_id)
);
CREATE UNIQUE INDEX uk_iot_rule_episode_active
    ON iot_rule_episode(rule_version_id, scope_object_id) WHERE state='ACTIVE';
CREATE INDEX idx_iot_rule_episode_scope
    ON iot_rule_episode(tenant_id, state, last_evaluated_at DESC);

CREATE TABLE iot_rule_execution (
    id INTEGER PRIMARY KEY,
    rule_version_id INTEGER NOT NULL REFERENCES iot_rule_version(id),
    episode_id INTEGER,
    trigger_mode TEXT NOT NULL,
    matched INTEGER NOT NULL,
    evaluated_at TIMESTAMP NOT NULL,
    duration_millis INTEGER NOT NULL,
    root_object_id TEXT NOT NULL,
    root_object_name TEXT NOT NULL,
    facts TEXT NOT NULL CHECK(json_valid(facts)),
    evidence TEXT NOT NULL CHECK(json_valid(evidence)),
    action_results TEXT NOT NULL CHECK(json_valid(action_results)),
    tenant_id INTEGER
);
CREATE INDEX idx_iot_rule_execution_version
    ON iot_rule_execution(rule_version_id, evaluated_at DESC);
CREATE INDEX idx_iot_rule_execution_episode
    ON iot_rule_execution(episode_id, evaluated_at DESC);
