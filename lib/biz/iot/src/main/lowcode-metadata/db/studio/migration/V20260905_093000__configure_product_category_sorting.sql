UPDATE lowcode_model
SET entity_config = JSONB_SET(
        entity_config,
        '{baseModels}',
        CASE
            WHEN entity_config -> 'baseModels' @> '["SORT"]'::JSONB
                THEN entity_config -> 'baseModels'
            ELSE entity_config -> 'baseModels' || '["SORT"]'::JSONB
        END,
        TRUE
    ),
    route_config = JSONB_SET(route_config, '{tree,sortProperty}', '"sort"'::JSONB, TRUE),
    update_time = TIMESTAMP '2026-09-05 09:30:00',
    version = version + 1
WHERE model_code = 'iotProductCategory';
