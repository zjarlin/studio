CREATE TABLE iot_simulation_session (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES iot_node(id),
    connection_id UUID NOT NULL REFERENCES iot_connection(id),
    configuration_revision TEXT NOT NULL,
    configuration JSONB NOT NULL,
    state TEXT NOT NULL DEFAULT 'RUNNING',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    stopped_at TIMESTAMPTZ
);
CREATE INDEX idx_iot_simulation_owner ON iot_simulation_session(owner_id,created_at DESC);
CREATE TABLE iot_simulation_observation (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    session_id UUID NOT NULL REFERENCES iot_simulation_session(id),
    kind TEXT NOT NULL,
    payload JSONB NOT NULL,
    observed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_iot_simulation_observation_session ON iot_simulation_observation(session_id,id DESC);
