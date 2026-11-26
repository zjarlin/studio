ALTER TABLE iot_thing_binding
    ALTER COLUMN capability_key DROP NOT NULL,
    ALTER COLUMN capability_version DROP NOT NULL;

DROP INDEX IF EXISTS uk_iot_thing_binding_owner_model_capability;

CREATE UNIQUE INDEX uk_iot_thing_binding_owner_model_capability
    ON iot_thing_binding (owner_node_id, thing_model_id, COALESCE(capability_key, ''))
    WHERE deleted = 0;
