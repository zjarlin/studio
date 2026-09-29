WITH job_model AS (
    SELECT id
    FROM lowcode_model
    WHERE model_code = 'siteJob'
)
DELETE FROM lowcode_field
WHERE model_id IN (SELECT id FROM job_model)
  AND field_code = 'recruitmentRequirements';

WITH job_model AS (
    SELECT id
    FROM lowcode_model
    WHERE model_code = 'siteJob'
), field_data(order_no, field_code, label, db_column) AS (
    VALUES
        (6, 'summary', '职位摘要', 'summary'),
        (7, 'responsibilities', '岗位职责', 'responsibilities'),
        (8, 'requirements', '职位要求', 'requirements'),
        (9, 'preferred', '加分项', 'preferred')
)
INSERT INTO lowcode_field (
    id, create_time, update_time, model_id, order_no, field_code, label, kotlin_type,
    db_column, required, list_visible, form_visible, form_control, serialized
)
SELECT
    -2026081312600 - field_data.order_no,
    TIMESTAMP '2026-08-13 13:00:00', TIMESTAMP '2026-08-13 13:00:00',
    job_model.id, field_data.order_no, field_data.field_code, field_data.label, 'String',
    field_data.db_column, false, true, true, 'textarea', false
FROM job_model
CROSS JOIN field_data
ON CONFLICT (model_id, field_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    kotlin_type = EXCLUDED.kotlin_type,
    db_column = EXCLUDED.db_column,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible,
    form_control = EXCLUDED.form_control,
    serialized = EXCLUDED.serialized;

UPDATE lowcode_field field
SET order_no = CASE field.field_code
        WHEN 'detailHtml' THEN 10
        WHEN 'sortOrder' THEN 11
        WHEN 'enabled' THEN 12
    END,
    update_time = TIMESTAMP '2026-08-13 12:59:00'
FROM lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'siteJob'
  AND field.field_code IN ('detailHtml', 'sortOrder', 'enabled');

UPDATE lowcode_route_binding
SET route_config = jsonb_set(
    route_config,
    '{properties}',
    '[{"name":"summary","type":"string","format":null,"required":false,"arrayItemType":null,"description":"职位摘要。"},{"name":"responsibilities","type":"string","format":null,"required":false,"arrayItemType":null,"description":"岗位职责。"},{"name":"requirements","type":"string","format":null,"required":false,"arrayItemType":null,"description":"职位要求。"},{"name":"preferred","type":"string","format":null,"required":false,"arrayItemType":null,"description":"加分项。"}]'::JSONB
),
    update_time = TIMESTAMP '2026-08-13 13:00:00',
    version = version + 1
WHERE route_config ->> 'className' = 'SiteJob'
  AND target_module = ':lib:biz:offcial';
