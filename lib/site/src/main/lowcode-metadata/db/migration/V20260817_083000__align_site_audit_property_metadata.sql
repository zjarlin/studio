-- Site entities inherit createdAt/updatedAt from their host-provided mapped superclasses.
-- Align DTO names and source paths with those inherited entity properties.
UPDATE lowcode_model model
SET entity_config = jsonb_set(
        model.entity_config,
        '{inheritedProperties}',
        COALESCE(
            (
                SELECT jsonb_agg(
                    CASE property ->> 'name'
                        WHEN 'createTime' THEN property || '{"name":"createdAt","dbColumn":"created_at"}'::jsonb
                        WHEN 'updateTime' THEN property || '{"name":"updatedAt","dbColumn":"updated_at"}'::jsonb
                        ELSE property
                    END
                    ORDER BY ordinal
                )
                FROM jsonb_array_elements(model.entity_config -> 'inheritedProperties')
                    WITH ORDINALITY AS inherited(property, ordinal)
            ),
            '[]'::jsonb
        )
    ),
    dto_definitions = COALESCE(
        (
            SELECT jsonb_agg(
                dto || jsonb_build_object(
                    'fields',
                    COALESCE(
                        (
                            SELECT jsonb_agg(
                                CASE field ->> 'sourcePath'
                                    WHEN 'createTime' THEN field || '{"name":"createdAt","sourcePath":"createdAt"}'::jsonb
                                    WHEN 'updateTime' THEN field || '{"name":"updatedAt","sourcePath":"updatedAt"}'::jsonb
                                    ELSE field
                                END
                                ORDER BY field_ordinal
                            )
                            FROM jsonb_array_elements(dto -> 'fields')
                                WITH ORDINALITY AS fields(field, field_ordinal)
                        ),
                        '[]'::jsonb
                    )
                )
                ORDER BY dto_ordinal
            )
            FROM jsonb_array_elements(model.dto_definitions)
                WITH ORDINALITY AS definitions(dto, dto_ordinal)
        ),
        '[]'::jsonb
    ),
    version = model.version + 1,
    update_time = TIMESTAMP '2026-08-17 08:30:00'
WHERE model.target_module = ':lib:biz:offcial';

UPDATE lowcode_route_binding binding
SET route_config = jsonb_set(
        binding.route_config,
        '{properties}',
        COALESCE(
            (
                SELECT jsonb_agg(
                    CASE property ->> 'name'
                        WHEN 'createTime' THEN property || '{"name":"createdAt"}'::jsonb
                        WHEN 'updateTime' THEN property || '{"name":"updatedAt"}'::jsonb
                        ELSE property
                    END
                    ORDER BY ordinal
                )
                FROM jsonb_array_elements(COALESCE(binding.route_config -> 'properties', '[]'::jsonb))
                    WITH ORDINALITY AS properties(property, ordinal)
            ),
            '[]'::jsonb
        )
    ),
    version = binding.version + 1,
    update_time = TIMESTAMP '2026-08-17 08:30:00'
WHERE binding.target_module = ':lib:biz:offcial';
