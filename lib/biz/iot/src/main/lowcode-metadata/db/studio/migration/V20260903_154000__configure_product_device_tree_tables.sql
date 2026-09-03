WITH tree_table_config(model_code, tree_table) AS (
    VALUES
        (
            'iotProduct',
            JSONB_BUILD_OBJECT(
                'treeModelCode', 'iotProductCategory',
                'queryParameter', 'categoryId',
                'nodeKeyProperty', 'id',
                'queryValueProperty', 'id',
                'draggable', TRUE
            )
        ),
        (
            'iotDevice',
            JSONB_BUILD_OBJECT(
                'treeModelCode', 'iotDeviceCategory',
                'queryParameter', 'categoryId',
                'nodeKeyProperty', 'id',
                'queryValueProperty', 'rawId',
                'nodeTypeProperty', 'nodeType',
                'queryParameterByNodeType', JSONB_BUILD_OBJECT(
                    'project', 'projectId',
                    'category', 'categoryId'
                ),
                'draggable', TRUE
            )
        )
)
UPDATE lowcode_model model
SET route_config = JSONB_SET(
        COALESCE(model.route_config, '{}'::JSONB),
        '{treeTable}',
        config.tree_table,
        TRUE
    ),
    update_time = TIMESTAMP '2026-09-03 15:40:00',
    version = model.version + 1
FROM tree_table_config config
WHERE model.model_code = config.model_code;
