UPDATE lowcode_model
SET name = 'IoT 设备接入配置',
    route_config = JSONB_SET(
        route_config,
        '{description}',
        TO_JSONB('节点连接与传输配置；专有编解码能力可选。'::TEXT)
    ),
    remark = '通用 MQTT、HTTP 和 JSON 接入不需要 capability Provider。',
    update_time = TIMESTAMP '2026-08-24 17:42:00',
    version = version + 1
WHERE model_code = 'iotDriverBinding';

UPDATE lowcode_field field
SET required = FALSE,
    label = CASE field.field_code
        WHEN 'capabilityKey' THEN '专有编解码能力（可选）'
        WHEN 'capabilityVersion' THEN '能力版本（可选）'
        ELSE field.label
    END,
    form_control = CASE field.field_code
        WHEN 'capabilityKey' THEN 'codec-capability-select'
        ELSE field.form_control
    END,
    update_time = TIMESTAMP '2026-08-24 17:42:00'
FROM lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'iotDriverBinding'
  AND field.field_code IN ('capabilityKey', 'capabilityVersion');
