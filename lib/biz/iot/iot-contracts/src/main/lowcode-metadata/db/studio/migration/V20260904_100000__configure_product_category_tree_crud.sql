-- 产品分类的层级保存在 base_node_relation；parentId 是树编辑器的虚拟字段，不映射 iot_product_category 列。
UPDATE lowcode_model
SET route_config = jsonb_set(
        jsonb_set(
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
    update_time = TIMESTAMP '2026-09-04 10:00:00',
    version = version + 1
WHERE model_code = 'iotProductCategory';

-- name 是现有 BaseNode 的可编辑字段；nodeType 由物理列默认值固定为 PRODUCT_CATEGORY。
INSERT INTO lowcode_field (
    id, create_time, update_time, model_id, order_no, field_code, label,
    kotlin_type, db_column, required, list_visible, form_visible, form_control,
    dict_code, default_value, remark, serialized, max_length, natural_key,
    create_writable, update_writable
)
VALUES (
    -20260904100001,
    TIMESTAMP '2026-09-04 10:00:00',
    TIMESTAMP '2026-09-04 10:00:00',
    (SELECT id FROM lowcode_model WHERE model_code = 'iotProductCategory'),
    10,
    'name',
    '分类名称',
    'String',
    'name',
    TRUE,
    TRUE,
    TRUE,
    'INPUT',
    NULL,
    NULL,
    NULL,
    FALSE,
    255,
    FALSE,
    TRUE,
    TRUE
)
ON CONFLICT (model_id, field_code) DO UPDATE SET
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    kotlin_type = EXCLUDED.kotlin_type,
    db_column = EXCLUDED.db_column,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible,
    form_control = EXCLUDED.form_control,
    dict_code = EXCLUDED.dict_code,
    default_value = EXCLUDED.default_value,
    max_length = EXCLUDED.max_length,
    create_writable = EXCLUDED.create_writable,
    update_writable = EXCLUDED.update_writable,
    update_time = EXCLUDED.update_time;
