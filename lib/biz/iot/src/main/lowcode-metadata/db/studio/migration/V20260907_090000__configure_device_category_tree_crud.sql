-- 设备分类同产品分类一样使用关系图树维护；设备分类没有排序字段，只支持换父级。
UPDATE lowcode_model
SET route_config = JSONB_SET(
        JSONB_SET(
            COALESCE(route_config, '{}'::JSONB),
            '{tree}',
            '{"parentIdProperty":"parentId","childrenProperty":"children","keywordProperty":"name","sortProperty":null}'::JSONB,
            TRUE
        ),
        '{enabledOperations}',
        CASE
            WHEN COALESCE(route_config -> 'enabledOperations', '[]'::JSONB) @> '["TREE"]'::JSONB
                THEN COALESCE(route_config -> 'enabledOperations', '[]'::JSONB)
            ELSE COALESCE(route_config -> 'enabledOperations', '[]'::JSONB) || '["TREE"]'::JSONB
        END,
        TRUE
    ),
    update_time = TIMESTAMP '2026-09-07 09:00:00',
    version = version + 1
WHERE model_code = 'iotDeviceCategory';
