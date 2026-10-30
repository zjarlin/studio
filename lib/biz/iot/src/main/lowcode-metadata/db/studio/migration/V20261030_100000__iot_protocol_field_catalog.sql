-- 协议目录元数据回填：线上元数据库里已经存在的
--   * iotProtocol 的 7 个术语/分类字段与 2 个查询条件，
--   * 「协议术语字段」模型 iotProtocolField（含 12 个字段、1 个关联、1 个查询），
-- 此前没有对应源码迁移，导致新工作区初始化后生成源码被判为失效、构建直接失败。
-- 这里把线上实际存在的元数据补成源码唯一真相，全部幂等：
-- 已有该数据的库只做补齐，不覆盖也不改主键。

-- 1) iotProtocol 恢复开放的写操作（线上实际是七项全开）。
UPDATE lowcode_model
SET route_config = JSONB_SET(
        route_config,
        '{enabledOperations}',
        '["LIST_BY_CONDITION","SIMPLE_LIST","PAGE","GET","CREATE","UPDATE","DELETE"]'::JSONB,
        TRUE
    ),
    update_time = TIMESTAMP '2026-10-16 12:26:36',
    version = version + 1
WHERE model_code = 'iotProtocol'
  AND route_config IS NOT NULL
  AND NOT (route_config -> 'enabledOperations' @> '["CREATE","UPDATE","DELETE"]'::JSONB);

-- 2) iotProtocol 的协议术语/分类字段。
INSERT INTO lowcode_field (
    id, create_time, update_time, model_id, order_no, field_code, label,
    kotlin_type, db_column, required, list_visible, form_visible, form_control,
    dict_code, default_value, remark, serialized, max_length, natural_key,
    create_writable, update_writable
)
VALUES
    (-202610301000101, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocol'), 6, 'builtin', '内置协议', 'Boolean', 'builtin', TRUE, TRUE, TRUE, 'SWITCH', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE),
    (-202610301000102, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocol'), 7, 'protocolCategory', '协议分类', 'String', 'protocol_category', FALSE, TRUE, TRUE, 'INPUT', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE),
    (-202610301000103, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocol'), 8, 'boundedContext', '限界上下文', 'String', 'bounded_context', FALSE, TRUE, TRUE, 'INPUT', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE),
    (-202610301000104, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocol'), 9, 'communicationModel', '通信模型', 'String', 'communication_model', FALSE, TRUE, TRUE, 'INPUT', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE),
    (-202610301000105, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocol'), 10, 'pointTerm', '「点」的称呼', 'String', 'point_term', FALSE, TRUE, TRUE, 'INPUT', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE),
    (-202610301000106, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocol'), 11, 'addressTerm', '「地址」的称呼', 'String', 'address_term', FALSE, TRUE, TRUE, 'INPUT', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE),
    (-202610301000107, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocol'), 12, 'description', '协议说明', 'String', 'description', FALSE, TRUE, TRUE, 'TEXTAREA', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE)
ON CONFLICT (model_id, field_code) DO NOTHING;

-- 3) iotProtocol 的两个查询条件：是否内置协议、所属限界上下文。
INSERT INTO lowcode_query (id, create_time, update_time, model_id, order_no, query_code, label, query_logic)
VALUES
    (-202610301000111, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocol'), 40, 'builtin', '是否内置协议。', 'AND'),
    (-202610301000112, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocol'), 50, 'boundedContext', '所属限界上下文。', 'AND')
ON CONFLICT (model_id, query_code) DO NOTHING;

INSERT INTO lowcode_query_condition (create_time, update_time, query_id, order_no, field_code, query_operator, value_type, param_name)
SELECT TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', query.id, 1, query.query_code, 'EQ', 'SINGLE', query.query_code
FROM lowcode_query query
WHERE query.id IN (-202610301000111, -202610301000112)
  AND NOT EXISTS (
      SELECT 1 FROM lowcode_query_condition existing
      WHERE existing.query_id = query.id AND existing.field_code = query.query_code
  );

-- 4) 「协议术语字段」模型：一条协议在连接与寻址上使用的术语字段。
INSERT INTO lowcode_model (
    id, create_time, update_time, feature_id, model_code, name, class_name,
    table_name, model_type, status, version, remark, entity_config, route_config
)
VALUES (
    -202610161200001,
    TIMESTAMP '2026-10-16 12:26:36',
    TIMESTAMP '2026-10-16 12:26:36',
    (SELECT id FROM library_feature WHERE feature_code = 'protocol'),
    'iotProtocolField',
    '协议术语字段',
    'IotProtocolField',
    'iot_protocol_field',
    'ENTITY',
    1,
    1,
    '描述一条协议在连接与寻址上使用的术语字段，供组态与接入表单按协议读取。',
    '{"sourceMode":"GENERATED","baseMode":"DEFAULT","baseModels":["BASE_ENTITY","DELETED"]}'::JSONB,
    '{"className":"IotProtocolField","displayName":"协议术语字段","path":"/iot/protocol-field","enabledOperations":["LIST_BY_CONDITION","SIMPLE_LIST","PAGE","GET","CREATE","UPDATE","DELETE"],"formRequiredFields":["label"],"menu":{"enabled":false}}'::JSONB
)
ON CONFLICT (model_code) DO NOTHING;

INSERT INTO lowcode_field (
    id, create_time, update_time, model_id, order_no, field_code, label,
    kotlin_type, db_column, required, list_visible, form_visible, form_control,
    dict_code, default_value, remark, serialized, max_length, natural_key,
    create_writable, update_writable
)
VALUES
    (-202610301000201, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocolField'), 10, 'protocolId', '所属协议', 'Long', 'protocol_id', TRUE, TRUE, TRUE, 'SELECT', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE),
    (-202610301000202, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocolField'), 20, 'fieldGroup', '字段分组', 'String', 'field_group', TRUE, TRUE, TRUE, 'INPUT', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE),
    (-202610301000203, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocolField'), 30, 'fieldKey', '字段编码', 'String', 'field_key', TRUE, TRUE, TRUE, 'INPUT', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE),
    (-202610301000204, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocolField'), 40, 'label', '字段名称', 'String', 'label', TRUE, TRUE, TRUE, 'INPUT', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE),
    (-202610301000205, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocolField'), 50, 'term', '术语 / 英文名', 'String', 'term', FALSE, TRUE, TRUE, 'INPUT', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE),
    (-202610301000206, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocolField'), 60, 'dataType', '数据类型', 'String', 'data_type', FALSE, TRUE, TRUE, 'INPUT', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE),
    (-202610301000207, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocolField'), 70, 'required', '必填', 'Boolean', 'required', TRUE, TRUE, TRUE, 'SWITCH', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE),
    (-202610301000208, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocolField'), 80, 'defaultValue', '默认值', 'String', 'default_value', FALSE, FALSE, TRUE, 'INPUT', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE),
    (-202610301000209, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocolField'), 90, 'valueRange', '典型值 / 范围', 'String', 'value_range', FALSE, TRUE, TRUE, 'TEXTAREA', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE),
    (-202610301000210, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocolField'), 100, 'howToFill', '填写方式', 'String', 'how_to_fill', FALSE, FALSE, TRUE, 'TEXTAREA', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE),
    (-202610301000211, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocolField'), 110, 'pitfall', '常见坑', 'String', 'pitfall', FALSE, FALSE, TRUE, 'TEXTAREA', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE),
    (-202610301000212, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocolField'), 120, 'sortNo', '排序', 'Int', 'sort_no', TRUE, TRUE, TRUE, 'INPUT_NUMBER', NULL, NULL, NULL, FALSE, NULL, FALSE, TRUE, TRUE)
ON CONFLICT (model_id, field_code) DO NOTHING;

INSERT INTO lowcode_relation (
    id, create_time, update_time, model_id, order_no, relation_code, label, relation_type,
    target_model_id, join_column, mapped_by, join_table, dissociate_action,
    required, list_visible, form_visible, create_writable, update_writable
)
VALUES (
    -202610301000301,
    TIMESTAMP '2026-10-16 12:26:36',
    TIMESTAMP '2026-10-16 12:26:36',
    (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocolField'),
    10,
    'protocol',
    '所属协议',
    'MANY_TO_ONE',
    (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocol'),
    'protocol_id',
    NULL, NULL, 'NONE',
    TRUE, FALSE, TRUE, TRUE, TRUE
)
ON CONFLICT (model_id, relation_code) DO NOTHING;

INSERT INTO lowcode_query (id, create_time, update_time, model_id, order_no, query_code, label, query_logic)
VALUES (
    -202610301000401,
    TIMESTAMP '2026-10-16 12:26:36',
    TIMESTAMP '2026-10-16 12:26:36',
    (SELECT id FROM lowcode_model WHERE model_code = 'iotProtocolField'),
    10,
    'protocolId',
    '所属协议。',
    'AND'
)
ON CONFLICT (model_id, query_code) DO NOTHING;

INSERT INTO lowcode_query_condition (create_time, update_time, query_id, order_no, field_code, query_operator, value_type, param_name)
SELECT TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', -202610301000401, 1, 'protocolId', 'EQ', 'SINGLE', 'protocolId'
WHERE EXISTS (SELECT 1 FROM lowcode_query WHERE id = -202610301000401)
  AND NOT EXISTS (
      SELECT 1 FROM lowcode_query_condition existing
      WHERE existing.query_id = -202610301000401 AND existing.field_code = 'protocolId'
  );
