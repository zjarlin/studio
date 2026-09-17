UPDATE lowcode_model
SET route_config = JSONB_SET(
        COALESCE(route_config, '{}'::JSONB),
        '{treeTable,nodeTypeDisplayValues}',
        '["PROJECT"]'::JSONB,
        TRUE
    ),
    update_time = TIMESTAMP '2026-09-17 11:00:00',
    version = version + 1
WHERE model_code = 'iotDevice'
  AND route_config #>> '{treeTable,nodeTypeProperty}' = 'nodeType'
  AND route_config #> '{treeTable,nodeTypeDisplayValues}' IS DISTINCT FROM '["PROJECT"]'::JSONB;
