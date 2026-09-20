ALTER TABLE iot_thing_binding
    ADD COLUMN IF NOT EXISTS connection_binding_id BIGINT;

CREATE INDEX IF NOT EXISTS idx_iot_thing_binding_connection
    ON iot_thing_binding (connection_binding_id)
    WHERE deleted = 0;

DROP INDEX IF EXISTS uk_iot_thing_binding_owner_model_capability;

CREATE UNIQUE INDEX uk_iot_thing_binding_owner_model_capability
    ON iot_thing_binding (
        owner_node_id,
        thing_model_id,
        COALESCE(connection_binding_id, 0),
        COALESCE(capability_key, '')
    )
    WHERE deleted = 0;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'fk_iot_thing_binding_connection'
    ) THEN
        ALTER TABLE iot_thing_binding
            ADD CONSTRAINT fk_iot_thing_binding_connection
            FOREIGN KEY (connection_binding_id)
            REFERENCES iot_driver_binding (id)
            ON DELETE RESTRICT;
    END IF;
END
$$;
