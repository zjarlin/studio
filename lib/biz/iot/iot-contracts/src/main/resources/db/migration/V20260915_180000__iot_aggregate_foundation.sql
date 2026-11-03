-- Stable graph identities are independent of IDs in existing typed entity tables.
-- No topology publication/version or business namespace machinery is introduced.
CREATE TABLE iot_node (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kind TEXT NOT NULL,
    source_type TEXT,
    source_id BIGINT,
    tenant_id BIGINT,
    archived BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (source_type, source_id),
    CHECK ((source_type IS NULL) = (source_id IS NULL))
);

CREATE TABLE iot_node_link (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    from_node_id UUID NOT NULL REFERENCES iot_node(id),
    to_node_id UUID NOT NULL REFERENCES iot_node(id),
    relation TEXT NOT NULL,
    slot TEXT NOT NULL DEFAULT '',
    sort INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (from_node_id, to_node_id, relation, slot),
    CHECK (from_node_id <> to_node_id)
);
CREATE INDEX idx_iot_node_link_target ON iot_node_link(to_node_id, relation);
CREATE UNIQUE INDEX uk_iot_node_single_target ON iot_node_link(from_node_id, relation)
    WHERE relation IN ('PRODUCT', 'MODEL', 'CONNECTION', 'INTERACTION');
CREATE UNIQUE INDEX uk_iot_node_component_slot ON iot_node_link(from_node_id, slot)
    WHERE relation = 'COMPONENT';
CREATE UNIQUE INDEX uk_iot_node_owned_instance ON iot_node_link(to_node_id, relation)
    WHERE relation IN ('COMPONENT', 'PROPERTY', 'ACTION', 'EVENT');
CREATE UNIQUE INDEX uk_iot_node_interaction_slot ON iot_node_link(from_node_id, relation, slot)
    WHERE relation IN ('PROPERTY', 'ACTION', 'EVENT');
CREATE UNIQUE INDEX uk_iot_interaction_binding ON iot_node_link(to_node_id)
    WHERE relation = 'INTERACTION';

CREATE TABLE iot_model_document (
    id UUID PRIMARY KEY REFERENCES iot_node(id),
    model_key TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version > 0),
    title TEXT NOT NULL,
    document JSONB NOT NULL CHECK (jsonb_typeof(document) = 'object'),
    digest TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_iot_model_key_version ON iot_model_document(model_key, version DESC);

CREATE TABLE iot_component_instance (
    id UUID PRIMARY KEY REFERENCES iot_node(id),
    component_key TEXT NOT NULL,
    instance_key TEXT NOT NULL,
    title TEXT NOT NULL
);

CREATE TABLE iot_connection (
    id UUID PRIMARY KEY REFERENCES iot_node(id),
    name TEXT NOT NULL,
    driver_id TEXT NOT NULL,
    protocol_code TEXT NOT NULL,
    connection_string TEXT NOT NULL,
    timeout_millis BIGINT NOT NULL DEFAULT 5000 CHECK (timeout_millis BETWEEN 500 AND 60000),
    interval_millis BIGINT NOT NULL DEFAULT 5000 CHECK (interval_millis BETWEEN 1000 AND 86400000),
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE iot_interaction_instance (
    id UUID PRIMARY KEY REFERENCES iot_node(id),
    identifier TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('PROPERTY', 'ACTION', 'EVENT'))
);

CREATE TABLE iot_interaction_binding (
    id UUID PRIMARY KEY REFERENCES iot_node(id),
    read_address TEXT,
    write_address TEXT,
    scale DOUBLE PRECISION NOT NULL DEFAULT 1,
    offset_value DOUBLE PRECISION NOT NULL DEFAULT 0,
    configuration JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE iot_assembly_state (
    owner_id UUID PRIMARY KEY REFERENCES iot_node(id),
    revision BIGINT NOT NULL DEFAULT 1,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE iot_operation (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_node_id UUID NOT NULL REFERENCES iot_node(id),
    tenant_id BIGINT,
    request_key TEXT NOT NULL,
    request_digest TEXT NOT NULL,
    configuration_revision TEXT NOT NULL,
    kind TEXT NOT NULL,
    interaction_key TEXT NOT NULL,
    state TEXT NOT NULL,
    input JSONB,
    result JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ,
    UNIQUE (device_node_id, request_key)
);

CREATE TABLE iot_observed_event (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    device_node_id UUID NOT NULL REFERENCES iot_node(id),
    tenant_id BIGINT,
    configuration_revision TEXT NOT NULL,
    interaction_key TEXT NOT NULL,
    source TEXT NOT NULL,
    source_time TIMESTAMPTZ,
    received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    data JSONB
);
CREATE INDEX idx_iot_observed_event_device_cursor ON iot_observed_event(device_node_id, id DESC);

CREATE TABLE iot_aggregate_telemetry (
    sampled_at TIMESTAMPTZ NOT NULL,
    property_id UUID NOT NULL REFERENCES iot_interaction_instance(id),
    device_node_id UUID NOT NULL REFERENCES iot_node(id),
    tenant_id BIGINT,
    configuration_revision TEXT NOT NULL,
    identifier TEXT NOT NULL,
    value JSONB,
    raw_value JSONB,
    quality TEXT NOT NULL,
    source_time TIMESTAMPTZ,
    error TEXT,
    PRIMARY KEY (sampled_at, property_id)
) PARTITION BY RANGE (sampled_at);
CREATE INDEX idx_iot_aggregate_telemetry_device_time ON iot_aggregate_telemetry(device_node_id, sampled_at DESC);

CREATE TABLE iot_aggregate_latest (
    property_id UUID PRIMARY KEY REFERENCES iot_interaction_instance(id),
    device_node_id UUID NOT NULL REFERENCES iot_node(id),
    sampled_at TIMESTAMPTZ NOT NULL,
    identifier TEXT NOT NULL,
    value JSONB,
    raw_value JSONB,
    quality TEXT NOT NULL,
    source_time TIMESTAMPTZ,
    error TEXT
);

CREATE TABLE iot_aggregate_collection_state (
    device_node_id UUID PRIMARY KEY REFERENCES iot_node(id),
    configuration_revision TEXT NOT NULL,
    last_attempt_at TIMESTAMPTZ,
    last_success_at TIMESTAMPTZ,
    next_poll_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    failures INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL DEFAULT 'WAITING',
    error TEXT
);

CREATE FUNCTION iot_ensure_aggregate_partition(sample_time TIMESTAMPTZ)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
    month_start TIMESTAMPTZ := date_trunc('month', sample_time AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
    month_end TIMESTAMPTZ := month_start + INTERVAL '1 month';
    partition_name TEXT := 'iot_aggregate_telemetry_' || to_char(sample_time AT TIME ZONE 'UTC', 'YYYYMM');
BEGIN
    IF to_regclass(partition_name) IS NULL THEN
        PERFORM pg_advisory_xact_lock(hashtextextended('iot.aggregate.partition', 0));
        IF to_regclass(partition_name) IS NULL THEN
            EXECUTE format('CREATE TABLE %I PARTITION OF iot_aggregate_telemetry FOR VALUES FROM (%L) TO (%L)',
                           partition_name, month_start, month_end);
        END IF;
    END IF;
END;
$$;

CREATE FUNCTION iot_immutable_model_document() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Published model documents are immutable; publish a new version instead';
END;
$$;
CREATE TRIGGER trg_iot_model_immutable BEFORE UPDATE OR DELETE ON iot_model_document
    FOR EACH ROW EXECUTE FUNCTION iot_immutable_model_document();

SELECT iot_ensure_aggregate_partition(now());
