CREATE UNIQUE INDEX uk_iot_device_simulator_binding
    ON iot_driver_binding (owner_node_id)
    WHERE deleted = 0 AND configuration->>'transport' = 'SIMULATOR';
