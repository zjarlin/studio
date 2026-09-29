CREATE TABLE IF NOT EXISTS ${studioSchema}.scada_project (
    project_key TEXT PRIMARY KEY,
    revision BIGINT NOT NULL DEFAULT 1 CHECK (revision > 0),
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    settings JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (project_key ~ '^[a-z][A-Za-z0-9]*(-[A-Za-z0-9]+)*$'),
    CHECK (jsonb_typeof(settings) = 'object')
);

CREATE TABLE IF NOT EXISTS ${studioSchema}.scada_screen (
    screen_key TEXT PRIMARY KEY,
    project_key TEXT NOT NULL REFERENCES ${studioSchema}.scada_project(project_key) ON DELETE CASCADE,
    revision BIGINT NOT NULL DEFAULT 1 CHECK (revision > 0),
    name TEXT NOT NULL,
    width INTEGER NOT NULL DEFAULT 1920 CHECK (width > 0),
    height INTEGER NOT NULL DEFAULT 1080 CHECK (height > 0),
    background TEXT NOT NULL DEFAULT 'transparent',
    document JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (screen_key ~ '^[a-z][A-Za-z0-9]*(-[A-Za-z0-9]+)*$'),
    CHECK (jsonb_typeof(document) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_scada_screen_project
    ON ${studioSchema}.scada_screen(project_key, screen_key);

CREATE TABLE IF NOT EXISTS ${studioSchema}.scada_flow (
    flow_key TEXT PRIMARY KEY,
    project_key TEXT NOT NULL REFERENCES ${studioSchema}.scada_project(project_key) ON DELETE CASCADE,
    revision BIGINT NOT NULL DEFAULT 1 CHECK (revision > 0),
    name TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT false,
    document JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (flow_key ~ '^[a-z][A-Za-z0-9]*(-[A-Za-z0-9]+)*$'),
    CHECK (jsonb_typeof(document) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_scada_flow_project
    ON ${studioSchema}.scada_flow(project_key, flow_key);

CREATE TABLE IF NOT EXISTS ${studioSchema}.scada_variable (
    project_key TEXT NOT NULL REFERENCES ${studioSchema}.scada_project(project_key) ON DELETE CASCADE,
    variable_key TEXT NOT NULL,
    value JSONB,
    quality TEXT NOT NULL DEFAULT 'GOOD',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (project_key, variable_key),
    CHECK (value IS NULL OR jsonb_typeof(value) IN ('string', 'number', 'boolean', 'null', 'object', 'array'))
);

CREATE TABLE IF NOT EXISTS ${studioSchema}.scada_run_log (
    id BIGSERIAL PRIMARY KEY,
    project_key TEXT NOT NULL REFERENCES ${studioSchema}.scada_project(project_key) ON DELETE CASCADE,
    flow_key TEXT,
    node_id TEXT,
    level TEXT NOT NULL DEFAULT 'INFO',
    message TEXT NOT NULL,
    payload JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (level IN ('DEBUG', 'INFO', 'WARN', 'ERROR'))
);

CREATE INDEX IF NOT EXISTS idx_scada_run_log_project_time
    ON ${studioSchema}.scada_run_log(project_key, created_at DESC);
