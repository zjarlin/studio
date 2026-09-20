WITH iot_library AS (
    SELECT library.id
    FROM library_definition library
    JOIN lowcode_definition definition ON definition.id = library.id
    WHERE definition.code = 'iot'
)
INSERT INTO library_feature (
    id, create_time, update_time, library_id, feature_code, name, description
)
SELECT -20260824164001, TIMESTAMP '2026-08-24 16:40:00', TIMESTAMP '2026-08-24 16:40:00',
       iot_library.id, 'driver', '驱动管理', '设备驱动能力与配置。'
FROM iot_library
ON CONFLICT (library_id, feature_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    name = EXCLUDED.name,
    description = EXCLUDED.description;

WITH iot_library AS (
    SELECT library.id
    FROM library_definition library
    JOIN lowcode_definition definition ON definition.id = library.id
    WHERE definition.code = 'iot'
), parent AS (
    SELECT feature.id, feature.library_id
    FROM library_feature feature
    JOIN iot_library ON iot_library.id = feature.library_id
    WHERE feature.feature_code = 'driver'
)
INSERT INTO library_feature (
    id, create_time, update_time, library_id, parent_id, feature_code, name, description
)
SELECT -20260824164002, TIMESTAMP '2026-08-24 16:40:00', TIMESTAMP '2026-08-24 16:40:00',
       parent.library_id, parent.id, 'driver.binding', '驱动配置', '节点驱动能力与物模型点位映射。'
FROM parent
ON CONFLICT (library_id, feature_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    parent_id = EXCLUDED.parent_id,
    name = EXCLUDED.name,
    description = EXCLUDED.description;

WITH binding_feature AS (
    SELECT feature.id
    FROM library_feature feature
    JOIN lowcode_definition library ON library.id = feature.library_id
    WHERE library.code = 'iot' AND feature.feature_code = 'driver.binding'
), model_data(
    id, model_code, name, class_name, table_name, route_config, remark
) AS (
    VALUES
        (
            -20260824164011::bigint, 'iotDriverBinding', 'IoT 驱动绑定', 'IotDriverBinding', 'iot_driver_binding',
            '{"className":"IotDriverBinding","description":"产品或设备节点的驱动能力与连接配置。","path":"/iot/driver-binding","enabledOperations":["CREATE","UPDATE","DELETE","DELETE_LIST","GET","PAGE","SIMPLE_LIST","LIST_BY_CONDITION"],"aliasPaths":[],"fetchPaths":[],"excludePaths":[],"properties":[],"queryFields":[],"customOperations":[]}'::jsonb,
            '配置必须通过 capability Provider 的 configSchema 校验。'
        ),
        (
            -20260824164012::bigint, 'iotThingBinding', 'IoT 物模型驱动映射', 'IotThingBinding', 'iot_thing_binding',
            '{"className":"IotThingBinding","description":"节点物模型与驱动协议地址的映射。","path":"/iot/thing-binding","enabledOperations":["CREATE","UPDATE","DELETE","DELETE_LIST","GET","PAGE","SIMPLE_LIST","LIST_BY_CONDITION"],"aliasPaths":[],"fetchPaths":[],"excludePaths":[],"properties":[],"queryFields":[],"customOperations":[]}'::jsonb,
            '配置必须通过 capability Provider 的 bindingSchema 校验。'
        )
)
INSERT INTO lowcode_model (
    id, create_time, update_time, model_code, name, feature_id, class_name, table_name,
    model_type, status, version, entity_config, route_config, remark
)
SELECT model_data.id, TIMESTAMP '2026-08-24 16:40:00', TIMESTAMP '2026-08-24 16:40:00',
       model_data.model_code, model_data.name, binding_feature.id, model_data.class_name,
       model_data.table_name, 'ENTITY', 1, 1,
       '{"baseModels":["BASE_ENTITY","TENANT","DELETED","STATUS"]}'::jsonb,
       model_data.route_config, model_data.remark
FROM model_data
CROSS JOIN binding_feature
ON CONFLICT (model_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    name = EXCLUDED.name,
    feature_id = EXCLUDED.feature_id,
    class_name = EXCLUDED.class_name,
    table_name = EXCLUDED.table_name,
    entity_config = EXCLUDED.entity_config,
    route_config = EXCLUDED.route_config,
    remark = EXCLUDED.remark;

WITH field_data(model_code, order_no, field_code, label, kotlin_type, db_column, required, form_control, serialized, max_length) AS (
    VALUES
        ('iotDriverBinding', 10, 'ownerNodeId', '所属节点', 'Long', 'owner_node_id', true, 'node-picker', false, NULL),
        ('iotDriverBinding', 11, 'capabilityKey', '驱动能力', 'String', 'capability_key', true, 'driver-capability-select', false, 100),
        ('iotDriverBinding', 12, 'capabilityVersion', '能力版本', 'String', 'capability_version', true, 'input', false, 32),
        ('iotDriverBinding', 13, 'configuration', '连接配置', 'tools.jackson.databind.JsonNode', 'configuration', true, 'driver-config', true, NULL),
        ('iotThingBinding', 10, 'ownerNodeId', '所属节点', 'Long', 'owner_node_id', true, 'node-picker', false, NULL),
        ('iotThingBinding', 11, 'thingModelId', '物模型', 'Long', 'thing_model_id', true, 'thing-model-picker', false, NULL),
        ('iotThingBinding', 12, 'capabilityKey', '驱动能力', 'String', 'capability_key', true, 'driver-capability-select', false, 100),
        ('iotThingBinding', 13, 'capabilityVersion', '能力版本', 'String', 'capability_version', true, 'input', false, 32),
        ('iotThingBinding', 14, 'configuration', '点位映射', 'tools.jackson.databind.JsonNode', 'configuration', true, 'thing-binding-config', true, NULL)
)
INSERT INTO lowcode_field (
    id, create_time, update_time, model_id, order_no, field_code, label, kotlin_type,
    db_column, required, list_visible, form_visible, form_control, default_value, serialized, max_length
)
SELECT
    -20260824164100 - row_number() OVER (ORDER BY model.id, field_data.order_no),
    TIMESTAMP '2026-08-24 16:40:00', TIMESTAMP '2026-08-24 16:40:00',
    model.id, field_data.order_no, field_data.field_code, field_data.label, field_data.kotlin_type,
    field_data.db_column, field_data.required, field_data.field_code <> 'configuration', true,
    field_data.form_control, NULL, field_data.serialized, field_data.max_length
FROM field_data
JOIN lowcode_model model ON model.model_code = field_data.model_code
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
    serialized = EXCLUDED.serialized,
    max_length = EXCLUDED.max_length;
