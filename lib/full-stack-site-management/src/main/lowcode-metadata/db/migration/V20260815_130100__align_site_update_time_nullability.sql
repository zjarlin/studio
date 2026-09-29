UPDATE lowcode_model model
SET entity_config = jsonb_set(
        model.entity_config,
        '{inheritedProperties}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN inherited.property ->> 'name' = 'updateTime'
                        THEN jsonb_set(inherited.property, '{required}', 'false'::JSONB)
                    ELSE inherited.property
                END
                ORDER BY inherited.ordinality
            )
            FROM jsonb_array_elements(
                model.entity_config -> 'inheritedProperties'
            ) WITH ORDINALITY AS inherited(property, ordinality)
        )
    ),
    update_time = CURRENT_TIMESTAMP,
    version = model.version + 1
WHERE model.target_module = ':lib:biz:offcial';
