UPDATE lowcode_dto
SET class_name = 'NewsInput',
    fields = (
        SELECT jsonb_agg(
            CASE field ->> 'name'
                WHEN 'title' THEN jsonb_set(
                    field,
                    '{validations}',
                    '[
                      {"code":"notBlank","message":"新闻标题不能为空","parameters":{}},
                      {"code":"maxLength","message":"新闻标题长度不能超过180","parameters":{"value":"180"}}
                    ]'::jsonb
                )
                WHEN 'category' THEN jsonb_set(
                    field,
                    '{validations}',
                    '[{"code":"maxLength","message":"新闻分类长度不能超过64","parameters":{"value":"64"}}]'::jsonb
                )
                WHEN 'summary' THEN jsonb_set(
                    field,
                    '{validations}',
                    '[{"code":"maxLength","message":"新闻摘要长度不能超过512","parameters":{"value":"512"}}]'::jsonb
                )
                WHEN 'author' THEN jsonb_set(
                    field,
                    '{validations}',
                    '[{"code":"maxLength","message":"新闻作者长度不能超过64","parameters":{"value":"64"}}]'::jsonb
                )
                ELSE field
            END
            ORDER BY field_order
        )
        FROM jsonb_array_elements(fields) WITH ORDINALITY AS item(field, field_order)
    ),
    version = version + 1,
    update_time = TIMESTAMP '2026-08-20 18:10:00'
WHERE dto_code = 'newsRequest';
