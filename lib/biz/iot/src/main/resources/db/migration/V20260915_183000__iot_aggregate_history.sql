-- A sample has its own identity: two readings can share a source timestamp.
ALTER TABLE iot_aggregate_telemetry DROP CONSTRAINT iot_aggregate_telemetry_pkey;
ALTER TABLE iot_aggregate_telemetry ADD COLUMN id UUID NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE iot_aggregate_telemetry ADD COLUMN provenance JSONB;
ALTER TABLE iot_aggregate_telemetry ADD PRIMARY KEY (sampled_at,id);
CREATE INDEX idx_iot_property_history ON iot_aggregate_telemetry(property_id,sampled_at DESC);

CREATE TABLE iot_connection_collection_state (
    device_node_id UUID NOT NULL REFERENCES iot_node(id),
    connection_id UUID NOT NULL REFERENCES iot_connection(id),
    configuration_revision TEXT NOT NULL,
    last_attempt_at TIMESTAMPTZ,
    last_success_at TIMESTAMPTZ,
    next_poll_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    failures INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL DEFAULT 'WAITING',
    error TEXT,
    PRIMARY KEY(device_node_id,connection_id)
);

CREATE OR REPLACE FUNCTION iot_ensure_aggregate_partition(sample_time TIMESTAMPTZ)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
    month_start TIMESTAMPTZ := date_trunc('month', sample_time AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
    month_end TIMESTAMPTZ := (date_trunc('month', sample_time AT TIME ZONE 'UTC') + INTERVAL '1 month') AT TIME ZONE 'UTC';
    partition_name TEXT := 'iot_aggregate_telemetry_' || to_char(sample_time AT TIME ZONE 'UTC', 'YYYYMM');
BEGIN
    IF to_regclass(partition_name) IS NULL THEN
        PERFORM pg_advisory_xact_lock(hashtextextended('iot.aggregate.partition',0));
        IF to_regclass(partition_name) IS NULL THEN
            EXECUTE format('CREATE TABLE %I PARTITION OF iot_aggregate_telemetry FOR VALUES FROM (%L) TO (%L)',
                partition_name,month_start,month_end);
        END IF;
    END IF;
END;
$$;

-- Preserve exact legacy keys, including whitespace, and unmodelled observations.
-- Old timestamps were local wall time in this host's Asia/Shanghai deployment.
-- Original rows (including original timestamp text) remain in provenance.
CREATE TEMP TABLE iot_history_identity(device_id BIGINT,identifier TEXT,device_node_id UUID,property_id UUID);
INSERT INTO iot_history_identity
SELECT DISTINCT d.device_id,d.attribute_key,n.id,(
    SELECT i.id FROM iot_node_link l JOIN iot_interaction_instance i ON i.id=l.to_node_id
    WHERE l.from_node_id=n.id AND l.relation='PROPERTY' AND i.identifier=d.attribute_key
)
FROM iot_device_data d JOIN iot_node n ON n.source_type='iot_device' AND n.source_id=d.device_id;

DO $$
DECLARE row_record RECORD; property_node UUID;
BEGIN
    FOR row_record IN SELECT * FROM iot_history_identity WHERE property_id IS NULL LOOP
        INSERT INTO iot_node(kind,archived,tenant_id)
            SELECT 'PROPERTY',true,tenant_id FROM iot_node WHERE id=row_record.device_node_id RETURNING id INTO property_node;
        INSERT INTO iot_interaction_instance(id,identifier,kind) VALUES(property_node,row_record.identifier,'PROPERTY');
        INSERT INTO iot_node_link(from_node_id,to_node_id,relation,slot)
            VALUES(row_record.device_node_id,property_node,'HISTORICAL_PROPERTY',row_record.identifier);
        UPDATE iot_history_identity SET property_id=property_node
            WHERE device_id=row_record.device_id AND identifier=row_record.identifier;
    END LOOP;
    FOR row_record IN SELECT DISTINCT date_trunc('month',COALESCE(upload_time,create_time) AT TIME ZONE 'Asia/Shanghai', 'UTC') AS month FROM iot_device_data LOOP
        PERFORM iot_ensure_aggregate_partition(row_record.month);
    END LOOP;
END;
$$;

INSERT INTO iot_aggregate_telemetry(sampled_at,property_id,device_node_id,configuration_revision,identifier,
    value,raw_value,quality,source_time,provenance)
SELECT COALESCE(d.upload_time,d.create_time) AT TIME ZONE 'Asia/Shanghai',i.property_id,i.device_node_id,
    'legacy',d.attribute_key,to_jsonb(d.attribute_value),to_jsonb(d.attribute_value),'LEGACY_UNVALIDATED',
    d.upload_time AT TIME ZONE 'Asia/Shanghai',jsonb_build_object('source','iot_device_data','row',to_jsonb(d),'timeZone','Asia/Shanghai')
FROM iot_device_data d JOIN iot_history_identity i ON i.device_id=d.device_id AND i.identifier=d.attribute_key;

INSERT INTO iot_import_note(source_type,source_id,reason,document)
SELECT 'iot_device_data',d.id,'Observation references a missing device; preserved without inventing an asset',to_jsonb(d)
FROM iot_device_data d WHERE NOT EXISTS(SELECT 1 FROM iot_history_identity i WHERE i.device_id=d.device_id);

INSERT INTO iot_aggregate_latest(property_id,device_node_id,sampled_at,identifier,value,raw_value,quality,source_time,error)
SELECT DISTINCT ON(property_id) property_id,device_node_id,sampled_at,identifier,value,raw_value,quality,source_time,error
FROM iot_aggregate_telemetry ORDER BY property_id,sampled_at DESC,id DESC;
DROP TABLE iot_history_identity;
