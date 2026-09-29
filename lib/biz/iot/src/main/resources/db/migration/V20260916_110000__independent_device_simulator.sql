CREATE TABLE iot_simulator (
    id BIGINT PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    description VARCHAR(2000),
    create_time TIMESTAMP NOT NULL DEFAULT now(),
    update_time TIMESTAMP,
    creator BIGINT,
    updater BIGINT,
    deleted BIGINT NOT NULL DEFAULT 0,
    tenant_id BIGINT
);
CREATE TABLE iot_simulator_configuration (
    simulator_id BIGINT PRIMARY KEY REFERENCES iot_simulator(id),
    revision BIGINT NOT NULL DEFAULT 0,
    configuration JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE iot_simulator_run (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    simulator_id BIGINT NOT NULL REFERENCES iot_simulator(id),
    configuration JSONB NOT NULL,
    endpoint TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'RUNNING',
    process_id UUID NOT NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    stopped_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX idx_iot_simulator_active ON iot_simulator_run(simulator_id) WHERE state='RUNNING';
CREATE TABLE iot_simulator_log (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    run_id UUID NOT NULL REFERENCES iot_simulator_run(id),
    kind TEXT NOT NULL,
    payload JSONB NOT NULL,
    observed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_iot_simulator_log_run ON iot_simulator_log(run_id,id DESC);
CREATE TABLE iot_simulator_link (
    owner_id UUID NOT NULL REFERENCES iot_node(id),
    connection_id UUID NOT NULL REFERENCES iot_connection(id),
    simulator_id BIGINT NOT NULL REFERENCES iot_simulator(id),
    PRIMARY KEY(owner_id,connection_id)
);
