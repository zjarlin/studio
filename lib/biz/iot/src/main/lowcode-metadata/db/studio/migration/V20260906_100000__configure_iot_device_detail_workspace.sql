INSERT INTO lowcode_model (
    id, create_time, update_time, feature_id, model_code, name, class_name,
    table_name, model_type, status, version, remark, entity_config, route_config
)
VALUES (
    -20260906100001,
    TIMESTAMP '2026-09-06 10:00:00',
    TIMESTAMP '2026-09-06 10:00:00',
    (SELECT id FROM library_feature WHERE feature_code = 'device'),
    'iotDeviceData',
    'IoT 设备遥测数据',
    'IotDeviceData',
    'iot_device_data',
    'ENTITY',
    1,
    1,
    '设备属性遥测记录，仅作为设备详情工作台的数据监测来源。',
    '{
      "sourceMode": "GENERATED",
      "baseMode": "INHERITED",
      "baseModels": [],
      "inheritedProperties": [
        {"name":"id","kotlinType":"Long","dbColumn":"id","required":true,"id":true,"createWritable":false,"updateWritable":false},
        {"name":"createTime","kotlinType":"java.time.LocalDateTime","dbColumn":"create_time","required":true,"createWritable":false,"updateWritable":false},
        {"name":"updateTime","kotlinType":"java.time.LocalDateTime","dbColumn":"update_time","required":false,"createWritable":false,"updateWritable":false}
      ]
    }'::JSONB,
    '{
      "className":"IotDeviceData",
      "description":"设备属性遥测记录。",
      "path":"/iot/device-data",
      "enabledOperations":["GET","LIST_BY_CONDITION","PAGE"],
      "defaultOrders":[{"propertyName":"uploadTime","direction":"DESC"}],
      "menu":{"enabled":false}
    }'::JSONB
)
ON CONFLICT (model_code) DO UPDATE SET
    name = EXCLUDED.name,
    class_name = EXCLUDED.class_name,
    table_name = EXCLUDED.table_name,
    status = EXCLUDED.status,
    remark = EXCLUDED.remark,
    entity_config = EXCLUDED.entity_config,
    route_config = EXCLUDED.route_config,
    update_time = EXCLUDED.update_time,
    version = lowcode_model.version + 1;

INSERT INTO lowcode_field (
    id, create_time, update_time, model_id, order_no, field_code, label,
    kotlin_type, db_column, required, list_visible, form_visible, form_control,
    dict_code, default_value, remark, serialized, max_length, natural_key,
    create_writable, update_writable
)
VALUES
    (-20260906100101, TIMESTAMP '2026-09-06 10:00:00', TIMESTAMP '2026-09-06 10:00:00', (SELECT id FROM lowcode_model WHERE model_code = 'iotDeviceData'), 10, 'deviceId', '设备编号', 'Long?', 'device_id', FALSE, FALSE, FALSE, 'INPUT', NULL, NULL, '关联设备编号。', FALSE, NULL, FALSE, FALSE, FALSE),
    (-20260906100102, TIMESTAMP '2026-09-06 10:00:00', TIMESTAMP '2026-09-06 10:00:00', (SELECT id FROM lowcode_model WHERE model_code = 'iotDeviceData'), 20, 'attributeKey', '属性标识', 'String', 'attribute_key', TRUE, TRUE, FALSE, 'INPUT', NULL, NULL, '物模型属性标识。', FALSE, 255, FALSE, FALSE, FALSE),
    (-20260906100103, TIMESTAMP '2026-09-06 10:00:00', TIMESTAMP '2026-09-06 10:00:00', (SELECT id FROM lowcode_model WHERE model_code = 'iotDeviceData'), 30, 'attributeValue', '属性值', 'String', 'attribute_value', TRUE, TRUE, FALSE, 'INPUT', NULL, NULL, '物模型属性值。', FALSE, NULL, FALSE, FALSE, FALSE),
    (-20260906100104, TIMESTAMP '2026-09-06 10:00:00', TIMESTAMP '2026-09-06 10:00:00', (SELECT id FROM lowcode_model WHERE model_code = 'iotDeviceData'), 40, 'description', '说明', 'String?', 'description', FALSE, TRUE, FALSE, 'TEXTAREA', NULL, NULL, '遥测记录说明。', FALSE, 1000, FALSE, FALSE, FALSE),
    (-20260906100105, TIMESTAMP '2026-09-06 10:00:00', TIMESTAMP '2026-09-06 10:00:00', (SELECT id FROM lowcode_model WHERE model_code = 'iotDeviceData'), 50, 'uploadTime', '采集时间', 'java.time.LocalDateTime', 'upload_time', TRUE, TRUE, FALSE, 'DATETIME', NULL, NULL, '设备上报时间。', FALSE, NULL, FALSE, FALSE, FALSE)
ON CONFLICT (model_id, field_code) DO UPDATE SET
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    kotlin_type = EXCLUDED.kotlin_type,
    db_column = EXCLUDED.db_column,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible,
    form_control = EXCLUDED.form_control,
    remark = EXCLUDED.remark,
    max_length = EXCLUDED.max_length,
    create_writable = EXCLUDED.create_writable,
    update_writable = EXCLUDED.update_writable,
    update_time = EXCLUDED.update_time;

INSERT INTO lowcode_query (
    id, create_time, update_time, model_id, order_no, query_code, label, query_logic
)
VALUES (
    -20260906100201,
    TIMESTAMP '2026-09-06 10:00:00',
    TIMESTAMP '2026-09-06 10:00:00',
    (SELECT id FROM lowcode_model WHERE model_code = 'iotDeviceData'),
    10,
    'deviceId',
    '设备编号',
    'AND'
)
ON CONFLICT (model_id, query_code) DO UPDATE SET
    label = EXCLUDED.label,
    query_logic = EXCLUDED.query_logic,
    update_time = EXCLUDED.update_time;

INSERT INTO lowcode_query_condition (
    id, create_time, update_time, query_id, order_no, field_code,
    query_operator, value_type, param_name
)
VALUES (
    -20260906100301,
    TIMESTAMP '2026-09-06 10:00:00',
    TIMESTAMP '2026-09-06 10:00:00',
    (SELECT id FROM lowcode_query WHERE model_id = (SELECT id FROM lowcode_model WHERE model_code = 'iotDeviceData') AND query_code = 'deviceId'),
    10,
    'deviceId',
    'EQ',
    'SINGLE',
    'deviceId'
)
ON CONFLICT (query_id, order_no) DO UPDATE SET
    field_code = EXCLUDED.field_code,
    query_operator = EXCLUDED.query_operator,
    value_type = EXCLUDED.value_type,
    param_name = EXCLUDED.param_name,
    update_time = EXCLUDED.update_time;

UPDATE lowcode_model
SET route_config = JSONB_SET(
        route_config,
        '{detailWorkspace}',
        '{
          "summary":[
            {"propertyPath":"name","label":"设备名称"},
            {"propertyPath":"deviceKey","label":"设备唯一标识"},
            {"propertyPath":"deviceStatus","label":"设备连接状态"},
            {"propertyPath":"product.name","label":"所属产品"},
            {"propertyPath":"address","label":"设备地址"},
            {"propertyPath":"onlineTime","label":"最后上线时间"}
          ],
          "tabs":[
            {
              "tabCode":"protocol",
              "label":"协议配置",
              "source":"RELATION",
              "propertyPath":"allProtocols",
              "columns":[
                {"propertyPath":"name","label":"协议名称"},
                {"propertyPath":"protocolKey","label":"协议标识"},
                {"propertyPath":"protocolType_dictText","label":"协议类型"},
                {"propertyPath":"config","label":"配置"}
              ]
            },
            {
              "tabCode":"properties",
              "label":"物模型属性",
              "source":"RELATION",
              "propertyPath":"allThingModels",
              "filterProperty":"type",
              "filterValue":"1",
              "columns":[
                {"propertyPath":"name","label":"属性名称"},
                {"propertyPath":"identifier","label":"标识"},
                {"propertyPath":"dataType_dictText","label":"数据类型"},
                {"propertyPath":"accessMode_dictText","label":"访问模式"},
                {"propertyPath":"unit","label":"单位"},
                {"propertyPath":"description","label":"说明"},
                {"propertyPath":"propertySpec","label":"属性配置"}
              ]
            },
            {
              "tabCode":"events",
              "label":"事件",
              "source":"RELATION",
              "propertyPath":"allThingModels",
              "filterProperty":"type",
              "filterValue":"2",
              "columns":[
                {"propertyPath":"name","label":"事件名称"},
                {"propertyPath":"identifier","label":"标识"},
                {"propertyPath":"eventSpec","label":"事件配置"},
                {"propertyPath":"description","label":"说明"}
              ]
            },
            {
              "tabCode":"services",
              "label":"服务",
              "source":"RELATION",
              "propertyPath":"allThingModels",
              "filterProperty":"type",
              "filterValue":"3",
              "columns":[
                {"propertyPath":"name","label":"服务名称"},
                {"propertyPath":"identifier","label":"标识"},
                {"propertyPath":"accessMode_dictText","label":"访问模式"},
                {"propertyPath":"serviceSpec","label":"服务配置"},
                {"propertyPath":"description","label":"说明"}
              ]
            },
            {
              "tabCode":"monitoring",
              "label":"数据监测",
              "source":"MODEL_PAGE",
              "sourceModelCode":"iotDeviceData",
              "queryParameter":"deviceId",
              "columns":[
                {"propertyPath":"uploadTime","label":"采集时间"},
                {"propertyPath":"attributeKey","label":"属性标识"},
                {"propertyPath":"attributeValue","label":"属性值"},
                {"propertyPath":"description","label":"说明"}
              ]
            },
            {
              "tabCode":"operationLogs",
              "label":"操作日志",
              "source":"REST_PAGE",
              "path":"/system/operate-log/page-list",
              "queryParameter":"bizId",
              "columns":[
                {"propertyPath":"operateTime","label":"操作时间"},
                {"propertyPath":"type","label":"业务类型"},
                {"propertyPath":"subType","label":"业务子类型"},
                {"propertyPath":"action","label":"操作"},
                {"propertyPath":"operator","label":"操作人"}
              ]
            }
          ]
        }'::JSONB,
        TRUE
    ),
    update_time = TIMESTAMP '2026-09-06 10:00:00',
    version = version + 1
WHERE model_code = 'iotDevice';

UPDATE lowcode_relation
SET form_visible = FALSE,
    create_writable = FALSE,
    update_writable = FALSE,
    update_time = TIMESTAMP '2026-09-06 10:00:00'
WHERE model_id IN (
    (SELECT id FROM lowcode_model WHERE model_code = 'iotProduct'),
    (SELECT id FROM lowcode_model WHERE model_code = 'iotDevice')
)
  AND relation_code IN ('protocol', 'protocols', 'thingModels', 'tags');

UPDATE lowcode_field
SET form_visible = FALSE,
    create_writable = FALSE,
    update_writable = FALSE,
    update_time = TIMESTAMP '2026-09-06 10:00:00'
WHERE model_id = (SELECT id FROM lowcode_model WHERE model_code = 'iotDevice')
  AND field_code IN ('config', 'displayConfig');

UPDATE lowcode_field
SET form_visible = FALSE,
    create_writable = FALSE,
    update_writable = FALSE,
    update_time = TIMESTAMP '2026-09-06 10:00:00'
WHERE model_id = (SELECT id FROM lowcode_model WHERE model_code = 'iotThingModel')
  AND field_code IN ('propertySpec', 'eventSpec', 'serviceSpec', 'protocolSpec');

UPDATE lowcode_model
SET route_config = route_config - 'excludePaths',
    update_time = TIMESTAMP '2026-09-06 10:00:00',
    version = version + 1
WHERE model_code = 'iotDeviceCommandLog';
