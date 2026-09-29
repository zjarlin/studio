UPDATE lowcode_model
SET route_config = JSONB_SET(
        route_config,
        '{treeTable,queryParameterByNodeType}',
        '{"PROJECT": "projectId"}'::JSONB,
        TRUE
    ),
    update_time = TIMESTAMP '2026-09-04 09:30:00',
    version = version + 1
WHERE model_code = 'iotDevice'
  AND route_config #>> '{treeTable,nodeTypeProperty}' = 'nodeType';
