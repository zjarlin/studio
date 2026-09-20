-- 设备导出列与可重新导入的自定义模板使用同一标题。
UPDATE lowcode_model model
SET route_config = jsonb_set(
        model.route_config,
        '{excel,exportColumns}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN excel_column.value ->> 'name' = 'categoryNames'
                        THEN jsonb_set(excel_column.value, '{description}', '"设备类型。"'::JSONB, false)
                    ELSE excel_column.value
                END
                ORDER BY excel_column.position
            )
            FROM jsonb_array_elements(model.route_config #> '{excel,exportColumns}')
                WITH ORDINALITY AS excel_column(value, position)
        ),
        false
    ),
    update_time = TIMESTAMP '2026-08-21 16:30:00'
WHERE model.model_code = 'iotDevice'
  AND jsonb_typeof(model.route_config #> '{excel,exportColumns}') = 'array';
