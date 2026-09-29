CREATE TABLE IF NOT EXISTS iot_driver_binding (
    id BIGINT PRIMARY KEY,
    create_time TIMESTAMP NOT NULL,
    update_time TIMESTAMP,
    updater BIGINT,
    creator BIGINT,
    tenant_id BIGINT,
    deleted INTEGER NOT NULL DEFAULT 0,
    status INTEGER NOT NULL DEFAULT 1,
    owner_node_id BIGINT NOT NULL,
    capability_key VARCHAR(100) NOT NULL,
    capability_version VARCHAR(32) NOT NULL,
    configuration JSONB NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_iot_driver_binding_owner_capability
    ON iot_driver_binding (owner_node_id, capability_key)
    WHERE deleted = 0;

CREATE TABLE IF NOT EXISTS iot_thing_binding (
    id BIGINT PRIMARY KEY,
    create_time TIMESTAMP NOT NULL,
    update_time TIMESTAMP,
    updater BIGINT,
    creator BIGINT,
    tenant_id BIGINT,
    deleted INTEGER NOT NULL DEFAULT 0,
    status INTEGER NOT NULL DEFAULT 1,
    owner_node_id BIGINT NOT NULL,
    thing_model_id BIGINT NOT NULL,
    capability_key VARCHAR(100) NOT NULL,
    capability_version VARCHAR(32) NOT NULL,
    configuration JSONB NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_iot_thing_binding_owner_model_capability
    ON iot_thing_binding (owner_node_id, thing_model_id, capability_key)
    WHERE deleted = 0;

CREATE INDEX IF NOT EXISTS idx_iot_thing_binding_thing_model
    ON iot_thing_binding (thing_model_id);
