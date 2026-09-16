-- Collection state is operational data and deliberately has no ORM-generated model.
CREATE TABLE iot_collection_state (
    binding_id BIGINT PRIMARY KEY REFERENCES iot_driver_binding(id),
    configuration_digest TEXT NOT NULL,
    state TEXT NOT NULL,
    last_attempt_at TIMESTAMPTZ NOT NULL,
    last_success_at TIMESTAMPTZ,
    next_poll_at TIMESTAMPTZ NOT NULL,
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    error TEXT
);

CREATE TABLE iot_telemetry (
    sampled_at TIMESTAMPTZ NOT NULL,
    binding_id BIGINT NOT NULL,
    tenant_id BIGINT,
    device_id BIGINT NOT NULL,
    identifier VARCHAR(100) NOT NULL,
    value JSONB,
    raw_value JSONB,
    quality VARCHAR(64) NOT NULL,
    error TEXT,
    received_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (sampled_at, binding_id, identifier)
) PARTITION BY RANGE (sampled_at);

CREATE INDEX idx_iot_telemetry_device_time
    ON iot_telemetry (tenant_id, device_id, identifier, sampled_at DESC);
CREATE INDEX idx_iot_telemetry_binding_time
    ON iot_telemetry (binding_id, sampled_at DESC);

CREATE TABLE iot_telemetry_latest (
    binding_id BIGINT NOT NULL,
    tenant_id BIGINT,
    device_id BIGINT NOT NULL,
    identifier VARCHAR(100) NOT NULL,
    sampled_at TIMESTAMPTZ NOT NULL,
    value JSONB,
    raw_value JSONB,
    quality VARCHAR(64) NOT NULL,
    error TEXT,
    PRIMARY KEY (binding_id, identifier)
);

CREATE OR REPLACE FUNCTION iot_ensure_telemetry_partition(sample_time TIMESTAMPTZ)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
    month_start TIMESTAMPTZ := date_trunc('month', sample_time AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
    month_end TIMESTAMPTZ;
    partition_name TEXT := 'iot_telemetry_' || to_char(sample_time AT TIME ZONE 'UTC', 'YYYYMM');
BEGIN
    month_end := (month_start AT TIME ZONE 'UTC' + INTERVAL '1 month') AT TIME ZONE 'UTC';
    IF to_regclass(partition_name) IS NULL THEN
        PERFORM pg_advisory_xact_lock(hashtextextended('iot.telemetry.partition', 0));
        IF to_regclass(partition_name) IS NULL THEN
            EXECUTE format('CREATE TABLE %I PARTITION OF iot_telemetry FOR VALUES FROM (%L) TO (%L)',
                partition_name, month_start, month_end);
        END IF;
    END IF;
END;
$$;

SELECT iot_ensure_telemetry_partition(now());
SELECT iot_ensure_telemetry_partition(now() + INTERVAL '1 month');

CREATE INDEX idx_iot_driver_binding_polling
    ON iot_driver_binding (owner_node_id)
    WHERE deleted = 0 AND status = 1 AND configuration->>'transport' = 'POLLING';

CREATE UNIQUE INDEX uk_iot_device_polling_binding
    ON iot_driver_binding (owner_node_id)
    WHERE deleted = 0 AND configuration->>'transport' = 'POLLING';

COMMENT ON TABLE iot_telemetry IS '设备采集时序数据，按 UTC 月份分区，历史数据只追加。';
COMMENT ON TABLE iot_telemetry_latest IS '每个连接点位最后一次采集结果，质量非 OK 时值不可作为有效遥测使用。';
