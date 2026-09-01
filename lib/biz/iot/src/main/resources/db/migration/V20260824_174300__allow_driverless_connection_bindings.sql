ALTER TABLE iot_driver_binding
    ALTER COLUMN capability_key DROP NOT NULL,
    ALTER COLUMN capability_version DROP NOT NULL;

DROP INDEX IF EXISTS uk_iot_driver_binding_owner_capability;

CREATE UNIQUE INDEX uk_iot_driver_binding_owner_capability
    ON iot_driver_binding (owner_node_id, capability_key)
    WHERE deleted = 0 AND capability_key IS NOT NULL;
