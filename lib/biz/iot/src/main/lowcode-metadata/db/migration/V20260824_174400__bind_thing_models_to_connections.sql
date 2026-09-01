WITH target_model AS (
    SELECT id
    FROM lowcode_model
    WHERE model_code = 'iotThingBinding'
)
INSERT INTO lowcode_field (
    id, create_time, update_time, model_id, order_no, field_code, label, kotlin_type,
    db_column, required, list_visible, form_visible, form_control, serialized
)
SELECT
    -20260824174401,
    TIMESTAMP '2026-08-24 17:44:00',
    TIMESTAMP '2026-08-24 17:44:00',
    target_model.id,
    12,
    'connectionBindingId',
    '连接配置',
    'Long',
    'connection_binding_id',
    FALSE,
    TRUE,
    TRUE,
    'connection-binding-picker',
    FALSE
FROM target_model
ON CONFLICT (model_id, field_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    kotlin_type = EXCLUDED.kotlin_type,
    db_column = EXCLUDED.db_column,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible,
    form_control = EXCLUDED.form_control;

UPDATE lowcode_field field
SET order_no = field.order_no + 1,
    update_time = TIMESTAMP '2026-08-24 17:44:00'
FROM lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'iotThingBinding'
  AND field.field_code IN ('capabilityKey', 'capabilityVersion', 'configuration');

UPDATE lowcode_model
SET route_config = JSONB_SET(
        route_config,
        '{description}',
        TO_JSONB('每个节点物模型独立选择连接、协议编解码能力和点位映射。'::TEXT)
    ),
    remark = '同一设备的不同物模型可以来自不同协议和连接。',
    update_time = TIMESTAMP '2026-08-24 17:44:00',
    version = version + 1
WHERE model_code = 'iotThingBinding';
