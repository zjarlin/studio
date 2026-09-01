UPDATE library_feature feature
SET name = CASE feature_code
        WHEN 'driver' THEN '设备接入'
        WHEN 'driver.binding' THEN '接入配置'
        ELSE name
    END,
    description = CASE feature_code
        WHEN 'driver' THEN '通用物模型接入与专有编解码能力。'
        WHEN 'driver.binding' THEN '节点连接配置与物模型协议映射。'
        ELSE description
    END,
    update_time = TIMESTAMP '2026-08-24 17:40:00'
FROM library_definition library
WHERE feature.library_id = library.id
  AND library.spec ->> 'dependency' = '//lib/biz/iot'
  AND feature.feature_code IN ('driver', 'driver.binding');

UPDATE lowcode_model
SET name = 'IoT 物模型接入映射',
    route_config = JSONB_SET(
        route_config,
        '{description}',
        TO_JSONB('节点物模型与上报数据或协议点位的映射；专有编解码能力可选。'::TEXT)
    ),
    remark = '默认由通用物模型接入 Schema 校验；仅专有协议使用 capability Provider。',
    update_time = TIMESTAMP '2026-08-24 17:40:00',
    version = version + 1
WHERE model_code = 'iotThingBinding';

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
    update_time = TIMESTAMP '2026-08-24 17:40:00'
FROM lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'iotThingBinding'
  AND field.field_code IN ('capabilityKey', 'capabilityVersion');

UPDATE library_definition
SET spec = JSONB_SET(
    spec,
    '{runtimeDependencies}',
    COALESCE(
        (
            SELECT JSONB_AGG(dependency ORDER BY dependency)
            FROM JSONB_ARRAY_ELEMENTS(spec -> 'runtimeDependencies') dependency
            WHERE dependency #>> '{}' <> '//lib/provider/iot-beilai'
        ),
        '[]'::JSONB
    ),
    TRUE
)
WHERE spec ->> 'dependency' = '//lib/biz/iot';
