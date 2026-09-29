-- 产品创建时间由数据库默认值生成，不接受客户端在新增或更新时写入。
UPDATE lowcode_model model
SET entity_config = jsonb_set(
        model.entity_config,
        '{inheritedProperties}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN inherited.property ->> 'name' = 'createTime'
                        THEN inherited.property || '{"createWritable":false,"updateWritable":false}'::JSONB
                    ELSE inherited.property
                END
                ORDER BY inherited.ordinality
            )
            FROM jsonb_array_elements(
                COALESCE(model.entity_config -> 'inheritedProperties', '[]'::JSONB)
            ) WITH ORDINALITY AS inherited(property, ordinality)
        ),
        TRUE
    ),
    update_time = TIMESTAMP '2026-09-02 16:30:00',
    version = model.version + 1
WHERE model.model_code = 'siteProduct';
