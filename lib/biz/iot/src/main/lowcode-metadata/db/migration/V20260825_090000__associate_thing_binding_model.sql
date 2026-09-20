WITH source_model AS (
    SELECT id
    FROM lowcode_model
    WHERE model_code = 'iotThingBinding'
), target_model AS (
    SELECT id
    FROM lowcode_model
    WHERE model_code = 'iotThingModel'
)
INSERT INTO lowcode_relation (
    id, create_time, update_time, model_id, order_no, relation_code, label, relation_type,
    target_model_id, join_column, mapped_by, join_table, join_table_join_column,
    join_table_inverse_column, required, list_visible, form_visible
)
SELECT
    -20260825090001,
    TIMESTAMP '2026-08-25 09:00:00',
    TIMESTAMP '2026-08-25 09:00:00',
    source_model.id,
    11,
    'thingModel',
    '物模型',
    'MANY_TO_ONE',
    target_model.id,
    'thing_model_id',
    NULL,
    NULL,
    NULL,
    NULL,
    TRUE,
    TRUE,
    TRUE
FROM source_model
CROSS JOIN target_model
ON CONFLICT (model_id, relation_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    relation_type = EXCLUDED.relation_type,
    target_model_id = EXCLUDED.target_model_id,
    join_column = EXCLUDED.join_column,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible;

DELETE FROM lowcode_field field
USING lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'iotThingBinding'
  AND field.field_code = 'thingModelId';

UPDATE lowcode_model
SET route_config = JSONB_SET(
        COALESCE(route_config, '{}'::JSONB),
        '{fetchPaths}',
        '["thingModel.id", "thingModel.identifier", "thingModel.name"]'::JSONB
    ),
    update_time = TIMESTAMP '2026-08-25 09:00:00',
    version = version + 1
WHERE model_code = 'iotThingBinding';
