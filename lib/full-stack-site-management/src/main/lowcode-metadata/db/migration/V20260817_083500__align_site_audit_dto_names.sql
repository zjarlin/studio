-- Idempotent follow-up for databases that applied the source-path repair before
-- the DTO field names were aligned with the inherited entity contract.
UPDATE lowcode_model model
SET dto_definitions = COALESCE(
        (
            SELECT jsonb_agg(
                dto || jsonb_build_object(
                    'fields',
                    COALESCE(
                        (
                            SELECT jsonb_agg(
                                CASE field ->> 'name'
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
    update_time = TIMESTAMP '2026-08-17 08:35:00'
WHERE model.target_module = ':lib:biz:offcial';
