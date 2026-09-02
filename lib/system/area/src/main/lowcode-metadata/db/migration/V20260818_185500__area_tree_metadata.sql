-- 地区树只持久化 parent_id，父子关系和叶子标记由 Jimmer 元数据推导。
DELETE FROM lowcode_field field
USING lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'area'
  AND field.field_code IN ('children', 'leafFlag', 'parentId');

UPDATE lowcode_model
SET entity_config = COALESCE(entity_config, '{}'::JSONB) || jsonb_build_object(
        'formulaProperties',
        $json$[
          {
            "propertyCode":"leafFlag",
            "label":"是否叶子节点",
            "kotlinType":"Boolean",
            "kind":"KOTLIN",
            "expression":"children.isEmpty()",
            "dependencies":["children"],
            "nullable":false
          }
        ]$json$::JSONB
    ),
    update_time = TIMESTAMP '2026-08-18 18:55:00',
    version = version + 1
WHERE model_code = 'area';

INSERT INTO lowcode_relation (
    id, create_time, model_id, order_no, relation_code, label, relation_type,
    target_model_id, join_column, mapped_by, join_table, join_table_join_column,
    join_table_inverse_column, required, list_visible, form_visible, dissociate_action
)
SELECT
    -20260818185501,
    TIMESTAMP '2026-08-18 18:55:00',
    model.id,
    1,
    'parent',
    '上级地区',
    'MANY_TO_ONE',
    model.id,
    'parent_id',
    NULL,
    NULL,
    NULL,
    NULL,
    FALSE,
    TRUE,
    TRUE,
    'SET_NULL'
FROM lowcode_model model
WHERE model.model_code = 'area'
ON CONFLICT (model_id, relation_code) DO UPDATE SET
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    relation_type = EXCLUDED.relation_type,
    target_model_id = EXCLUDED.target_model_id,
    join_column = EXCLUDED.join_column,
    mapped_by = EXCLUDED.mapped_by,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible,
    dissociate_action = EXCLUDED.dissociate_action;

INSERT INTO lowcode_relation (
    id, create_time, model_id, order_no, relation_code, label, relation_type,
    target_model_id, join_column, mapped_by, join_table, join_table_join_column,
    join_table_inverse_column, required, list_visible, form_visible, dissociate_action
)
SELECT
    -20260818185502,
    TIMESTAMP '2026-08-18 18:55:00',
    model.id,
    2,
    'children',
    '下级地区',
    'ONE_TO_MANY',
    model.id,
    NULL,
    'parent',
    NULL,
    NULL,
    NULL,
    TRUE,
    TRUE,
    FALSE,
    'NONE'
FROM lowcode_model model
WHERE model.model_code = 'area'
ON CONFLICT (model_id, relation_code) DO UPDATE SET
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    relation_type = EXCLUDED.relation_type,
    target_model_id = EXCLUDED.target_model_id,
    join_column = EXCLUDED.join_column,
    mapped_by = EXCLUDED.mapped_by,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible,
    dissociate_action = EXCLUDED.dissociate_action;
