UPDATE lowcode_model
SET route_config = JSONB_BUILD_OBJECT(
        'packageName', 'site.addzero.biz.iot.thing',
        'qualifiedName', 'site.addzero.biz.iot.thing.generated.entity.IotTag',
        'aliasPaths', '[]'::JSONB,
        'fetchPaths', '[]'::JSONB,
        'excludePaths', '[]'::JSONB,
        'properties', '[]'::JSONB,
        'queryFields', '[]'::JSONB,
        'defaultOrders', '[]'::JSONB,
        'customOperations', '[]'::JSONB,
        'dtoSchemas', '[]'::JSONB,
        'agentExposure', '{"operations":{}}'::JSONB
    ) || route_config,
    update_time = TIMESTAMP '2026-09-06 09:20:00',
    version = version + 1
WHERE model_code = 'iotTag';
