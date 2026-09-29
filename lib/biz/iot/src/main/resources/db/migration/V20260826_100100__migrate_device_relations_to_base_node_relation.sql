DO $$
BEGIN
    IF TO_REGCLASS('iot_device_relation') IS NULL THEN
        RETURN;
    END IF;

    INSERT INTO base_node_relation (
        id,
        create_time,
        update_time,
        graph_id,
        from_node_id,
        to_node_id,
        relation
    )
    SELECT
        id,
        create_time,
        update_time,
        rule_plan_id,
        from_device_id,
        to_device_id,
        relation
    FROM iot_device_relation
    ON CONFLICT (id) DO UPDATE SET
        create_time = EXCLUDED.create_time,
        update_time = EXCLUDED.update_time,
        graph_id = EXCLUDED.graph_id,
        from_node_id = EXCLUDED.from_node_id,
        to_node_id = EXCLUDED.to_node_id,
        relation = EXCLUDED.relation;

    DROP TABLE iot_device_relation;
END $$;
