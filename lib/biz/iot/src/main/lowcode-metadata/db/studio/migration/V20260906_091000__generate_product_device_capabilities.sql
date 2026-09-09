INSERT INTO lowcode_model (
    id, create_time, update_time, feature_id, model_code, name, class_name,
    table_name, model_type, status, version, remark, entity_config, route_config
)
VALUES (
    -20260906090001,
    TIMESTAMP '2026-09-06 09:10:00',
    TIMESTAMP '2026-09-06 09:10:00',
    (SELECT id FROM library_feature WHERE feature_code = 'thing'),
    'iotTag',
    'IoT 标签',
    'IotTag',
    'iot_tag',
    'ENTITY',
    1,
    1,
    '产品与设备可复用的标签定义；设备同键标签覆盖产品标签。',
    '{"sourceMode":"GENERATED","baseMode":"DEFAULT","baseModels":["BASE_ENTITY","DELETED"]}'::JSONB,
    '{"className":"IotTag","description":"产品与设备可复用的标签定义。","path":"/iot/tag","enabledOperations":["CREATE","DELETE","DELETE_LIST","GET","LIST_BY_CONDITION","PAGE","SIMPLE_LIST","UPDATE","UPSERT"],"formRequiredFields":["name","tagKey"],"menu":{"enabled":true}}'::JSONB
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
    (-20260906090101, TIMESTAMP '2026-09-06 09:10:00', TIMESTAMP '2026-09-06 09:10:00', (SELECT id FROM lowcode_model WHERE model_code = 'iotTag'), 10, 'name', '标签名称', 'String', 'name', TRUE, TRUE, TRUE, 'INPUT', NULL, NULL, '面向用户显示的标签名称。', FALSE, 255, FALSE, TRUE, TRUE),
    (-20260906090102, TIMESTAMP '2026-09-06 09:10:00', TIMESTAMP '2026-09-06 09:10:00', (SELECT id FROM lowcode_model WHERE model_code = 'iotTag'), 20, 'tagKey', '标签键', 'String', 'tag_key', TRUE, TRUE, TRUE, 'INPUT', NULL, NULL, '继承与覆盖使用的稳定键。', FALSE, 100, FALSE, TRUE, TRUE),
    (-20260906090103, TIMESTAMP '2026-09-06 09:10:00', TIMESTAMP '2026-09-06 09:10:00', (SELECT id FROM lowcode_model WHERE model_code = 'iotTag'), 30, 'tagValue', '标签值', 'String?', 'tag_value', FALSE, TRUE, TRUE, 'INPUT', NULL, NULL, '标签值。', FALSE, 500, FALSE, TRUE, TRUE),
    (-20260906090104, TIMESTAMP '2026-09-06 09:10:00', TIMESTAMP '2026-09-06 09:10:00', (SELECT id FROM lowcode_model WHERE model_code = 'iotTag'), 40, 'description', '标签说明', 'String?', 'description', FALSE, TRUE, TRUE, 'TEXTAREA', NULL, NULL, '标签说明。', FALSE, 1000, FALSE, TRUE, TRUE)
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
VALUES
    (-20260906090201, TIMESTAMP '2026-09-06 09:10:00', TIMESTAMP '2026-09-06 09:10:00', (SELECT id FROM lowcode_model WHERE model_code = 'iotTag'), 10, 'name', '标签名称', 'AND'),
    (-20260906090202, TIMESTAMP '2026-09-06 09:10:00', TIMESTAMP '2026-09-06 09:10:00', (SELECT id FROM lowcode_model WHERE model_code = 'iotTag'), 20, 'tagKey', '标签键', 'AND'),
    (-20260906090203, TIMESTAMP '2026-09-06 09:10:00', TIMESTAMP '2026-09-06 09:10:00', (SELECT id FROM lowcode_model WHERE model_code = 'iotTag'), 30, 'tagValue', '标签值', 'AND'),
    (-20260906090204, TIMESTAMP '2026-09-06 09:10:00', TIMESTAMP '2026-09-06 09:10:00', (SELECT id FROM lowcode_model WHERE model_code = 'iotDriverBinding'), 10, 'ownerNodeId', '所属节点', 'AND')
ON CONFLICT (model_id, query_code) DO UPDATE SET
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    query_logic = EXCLUDED.query_logic,
    update_time = EXCLUDED.update_time;

INSERT INTO lowcode_query_condition (
    id, create_time, update_time, query_id, order_no, field_code,
    query_operator, value_type, param_name
)
VALUES
    (-20260906090301, TIMESTAMP '2026-09-06 09:10:00', TIMESTAMP '2026-09-06 09:10:00', (SELECT id FROM lowcode_query WHERE model_id = (SELECT id FROM lowcode_model WHERE model_code = 'iotTag') AND query_code = 'name'), 10, 'name', 'LIKE', 'SINGLE', 'name'),
    (-20260906090302, TIMESTAMP '2026-09-06 09:10:00', TIMESTAMP '2026-09-06 09:10:00', (SELECT id FROM lowcode_query WHERE model_id = (SELECT id FROM lowcode_model WHERE model_code = 'iotTag') AND query_code = 'tagKey'), 10, 'tagKey', 'LIKE', 'SINGLE', 'tagKey'),
    (-20260906090303, TIMESTAMP '2026-09-06 09:10:00', TIMESTAMP '2026-09-06 09:10:00', (SELECT id FROM lowcode_query WHERE model_id = (SELECT id FROM lowcode_model WHERE model_code = 'iotTag') AND query_code = 'tagValue'), 10, 'tagValue', 'LIKE', 'SINGLE', 'tagValue'),
    (-20260906090304, TIMESTAMP '2026-09-06 09:10:00', TIMESTAMP '2026-09-06 09:10:00', (SELECT id FROM lowcode_query WHERE model_id = (SELECT id FROM lowcode_model WHERE model_code = 'iotDriverBinding') AND query_code = 'ownerNodeId'), 10, 'ownerNodeId', 'EQ', 'SINGLE', 'ownerNodeId')
ON CONFLICT (query_id, order_no) DO UPDATE SET
    field_code = EXCLUDED.field_code,
    query_operator = EXCLUDED.query_operator,
    value_type = EXCLUDED.value_type,
    param_name = EXCLUDED.param_name,
    update_time = EXCLUDED.update_time;

INSERT INTO lowcode_relation (
    id, create_time, update_time, model_id, order_no, relation_code, label,
    relation_type, target_model_id, join_column, mapped_by, join_table,
    join_table_join_column, join_table_inverse_column, dissociate_action,
    required, list_visible, form_visible, create_writable, update_writable
)
VALUES
    (-20260906090401, TIMESTAMP '2026-09-06 09:10:00', TIMESTAMP '2026-09-06 09:10:00', (SELECT id FROM lowcode_model WHERE model_code = 'iotProduct'), 105, 'protocols', '附加接入协议', 'MANY_TO_MANY', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocol'), NULL, NULL, 'iot_product_protocol', 'product_id', 'protocol_id', 'NONE', FALSE, TRUE, TRUE, TRUE, TRUE),
    (-20260906090402, TIMESTAMP '2026-09-06 09:10:00', TIMESTAMP '2026-09-06 09:10:00', (SELECT id FROM lowcode_model WHERE model_code = 'iotProduct'), 106, 'tags', '产品标签', 'MANY_TO_MANY', (SELECT id FROM lowcode_model WHERE model_code = 'iotTag'), NULL, NULL, 'iot_product_tag', 'product_id', 'tag_id', 'NONE', FALSE, TRUE, TRUE, TRUE, TRUE),
    (-20260906090403, TIMESTAMP '2026-09-06 09:10:00', TIMESTAMP '2026-09-06 09:10:00', (SELECT id FROM lowcode_model WHERE model_code = 'iotDevice'), 107, 'protocols', '设备自有协议', 'MANY_TO_MANY', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocol'), NULL, NULL, 'iot_device_protocol', 'device_id', 'protocol_id', 'NONE', FALSE, TRUE, TRUE, TRUE, TRUE),
    (-20260906090404, TIMESTAMP '2026-09-06 09:10:00', TIMESTAMP '2026-09-06 09:10:00', (SELECT id FROM lowcode_model WHERE model_code = 'iotDevice'), 108, 'tags', '设备自有标签', 'MANY_TO_MANY', (SELECT id FROM lowcode_model WHERE model_code = 'iotTag'), NULL, NULL, 'iot_device_tag', 'device_id', 'tag_id', 'NONE', FALSE, TRUE, TRUE, TRUE, TRUE)
ON CONFLICT (model_id, relation_code) DO UPDATE SET
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    relation_type = EXCLUDED.relation_type,
    target_model_id = EXCLUDED.target_model_id,
    join_column = EXCLUDED.join_column,
    mapped_by = EXCLUDED.mapped_by,
    join_table = EXCLUDED.join_table,
    join_table_join_column = EXCLUDED.join_table_join_column,
    join_table_inverse_column = EXCLUDED.join_table_inverse_column,
    dissociate_action = EXCLUDED.dissociate_action,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible,
    create_writable = EXCLUDED.create_writable,
    update_writable = EXCLUDED.update_writable,
    update_time = EXCLUDED.update_time;

UPDATE lowcode_relation relation
SET label = CASE relation.relation_code
        WHEN 'protocol' THEN '默认接入协议'
        WHEN 'thingModels' THEN '产品物模型（属性/事件/服务）'
    END,
    update_time = TIMESTAMP '2026-09-06 09:10:00'
FROM lowcode_model model
WHERE relation.model_id = model.id
  AND model.model_code = 'iotProduct'
  AND relation.relation_code IN ('protocol', 'thingModels');

UPDATE lowcode_relation relation
SET label = '设备自有物模型（同类型同标识覆盖产品）',
    update_time = TIMESTAMP '2026-09-06 09:10:00'
FROM lowcode_model model
WHERE relation.model_id = model.id
  AND model.model_code = 'iotDevice'
  AND relation.relation_code = 'thingModels';

UPDATE lowcode_model
SET entity_config = JSONB_SET(
        entity_config,
        '{formulaProperties}',
        COALESCE(entity_config -> 'formulaProperties', '[]'::JSONB) ||
        '[{"propertyCode":"allProtocols","label":"全部产品协议","kotlinType":"List<site.addzero.biz.iot.protocol.generated.entity.IotProtocol>","kind":"KOTLIN","expression":"site.addzero.biz.iot.thing.mergeProtocols(listOfNotNull(protocol), protocols)","dependencies":["protocol.id","protocol.protocolKey","protocols.id","protocols.protocolKey"],"nullable":false,"description":"默认协议与附加协议的去重集合。"}]'::JSONB,
        TRUE
    ),
    route_config = JSONB_SET(
        route_config,
        '{fetchPaths}',
        COALESCE(route_config -> 'fetchPaths', '[]'::JSONB) || '["allProtocols","protocols.*","tags.*"]'::JSONB,
        TRUE
    ),
    update_time = TIMESTAMP '2026-09-06 09:10:00',
    version = version + 1
WHERE model_code = 'iotProduct';

UPDATE lowcode_model
SET entity_config = JSONB_SET(
        entity_config,
        '{formulaProperties}',
        COALESCE(entity_config -> 'formulaProperties', '[]'::JSONB) ||
        '[{"propertyCode":"allProtocols","label":"全部有效协议","kotlinType":"List<site.addzero.biz.iot.protocol.generated.entity.IotProtocol>","kind":"KOTLIN","expression":"site.addzero.biz.iot.thing.mergeProtocols(product?.allProtocols.orEmpty(), protocols)","dependencies":["product.allProtocols.id","product.allProtocols.protocolKey","protocols.id","protocols.protocolKey"],"nullable":false,"description":"产品协议与设备自有协议的有效合并结果，设备同解析码协议覆盖产品协议。"},{"propertyCode":"allTags","label":"全部有效标签","kotlinType":"List<site.addzero.biz.iot.thing.generated.entity.IotTag>","kind":"KOTLIN","expression":"site.addzero.biz.iot.thing.mergeTags(product?.tags.orEmpty(), tags)","dependencies":["product.tags.tagKey","tags.tagKey"],"nullable":false,"description":"产品标签与设备自有标签的有效合并结果，设备同键标签覆盖产品标签。"}]'::JSONB,
        TRUE
    ),
    route_config = JSONB_SET(
        route_config,
        '{fetchPaths}',
        COALESCE(route_config -> 'fetchPaths', '[]'::JSONB) || '["allProtocols","allTags","product.allProtocols.*","product.tags.*","protocols.*","tags.*"]'::JSONB,
        TRUE
    ),
    update_time = TIMESTAMP '2026-09-06 09:10:00',
    version = version + 1
WHERE model_code = 'iotDevice';

UPDATE lowcode_model
SET name = CASE model_code
        WHEN 'iotThingModel' THEN 'IoT 物模型与事件'
        WHEN 'iotDriverBinding' THEN 'IoT 连接配置'
        ELSE name
    END,
    route_config = JSONB_SET(
        COALESCE(route_config, '{}'::JSONB),
        '{menu}',
        '{"enabled":true}'::JSONB,
        TRUE
    ),
    update_time = TIMESTAMP '2026-09-06 09:10:00',
    version = version + 1
WHERE model_code IN ('iotThingModel', 'iotProtocol', 'iotDriverBinding');

UPDATE lowcode_field field
SET label = '所属产品或设备节点',
    remark = '产品编号或设备编号；设备运行时按产品到设备顺序继承连接。',
    update_time = TIMESTAMP '2026-09-06 09:10:00'
FROM lowcode_model model
WHERE field.model_id = model.id
  AND model.model_code = 'iotDriverBinding'
  AND field.field_code = 'ownerNodeId';

UPDATE library_feature
SET description = '可被多个产品和设备复用的属性、服务、事件物模型与标签。',
    update_time = TIMESTAMP '2026-09-06 09:10:00'
WHERE feature_code = 'thing';
