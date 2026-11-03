DO $$
BEGIN
    IF TO_REGCLASS('base_node_relation') IS NULL THEN
        RETURN;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = CURRENT_SCHEMA()
          AND table_name = 'iot_device_category'
          AND column_name = 'parent_id'
    ) THEN
        INSERT INTO base_node_relation (
            id,
            create_time,
            graph_id,
            graph_version,
            from_node_id,
            to_node_id,
            relation
        )
        SELECT
            -child.id,
            CURRENT_TIMESTAMP,
            NULL,
            1,
            child.parent_id,
            child.id,
            'contains'
        FROM iot_device_category child
        JOIN iot_device_category parent ON parent.id = child.parent_id
        WHERE child.id > 0
          AND child.parent_id > 0
          AND child.parent_id <> child.id
        ON CONFLICT (id) DO UPDATE SET
            graph_id = EXCLUDED.graph_id,
            graph_version = EXCLUDED.graph_version,
            from_node_id = EXCLUDED.from_node_id,
            to_node_id = EXCLUDED.to_node_id,
            relation = EXCLUDED.relation,
            update_time = CURRENT_TIMESTAMP;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = CURRENT_SCHEMA()
          AND table_name = 'iot_product_category'
          AND column_name = 'parent_id'
    ) THEN
        INSERT INTO base_node_relation (
            id,
            create_time,
            graph_id,
            graph_version,
            from_node_id,
            to_node_id,
            relation
        )
        SELECT
            -child.id,
            CURRENT_TIMESTAMP,
            NULL,
            1,
            child.parent_id,
            child.id,
            'contains'
        FROM iot_product_category child
        JOIN iot_product_category parent ON parent.id = child.parent_id
        WHERE child.id > 0
          AND child.parent_id > 0
          AND child.parent_id <> child.id
        ON CONFLICT (id) DO UPDATE SET
            graph_id = EXCLUDED.graph_id,
            graph_version = EXCLUDED.graph_version,
            from_node_id = EXCLUDED.from_node_id,
            to_node_id = EXCLUDED.to_node_id,
            relation = EXCLUDED.relation,
            update_time = CURRENT_TIMESTAMP;
    END IF;
END $$;
