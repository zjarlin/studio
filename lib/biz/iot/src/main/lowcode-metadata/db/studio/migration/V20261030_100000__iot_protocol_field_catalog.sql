-- 协议目录元数据回填：协议管理（iotProtocol 的 7 个术语/分类字段 + 2 个查询条件）
-- 与「协议术语字段」模型（iotProtocolField）此前只存在于已部署的元数据库，
-- 源码里没有对应迁移，导致新工作区初始化后生成源码被判为失效。
-- 这里把线上实际存在的元数据补进源码，作为唯一真相；对已应用过它的库全幂等。

-- 1) iotProtocol 开放的写操作恢复为线上实际的七项（此前数据库里是 CREATE/UPDATE/DELETE 全开）。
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
SELECT * FROM (VALUES
    (-202610301000101::BIGINT, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', 'builtin', '内置协议', 'Boolean', 'builtin', TRUE, TRUE, TRUE, 'SWITCH', NULL::TEXT, NULL::TEXT, NULL::TEXT, FALSE, NULL::INTEGER, FALSE, TRUE, TRUE),
    (-202610301000102::BIGINT, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', 'protocolCategory', '协议分类', 'String', 'protocol_category', FALSE, TRUE, TRUE, 'INPUT', NULL::TEXT, NULL::TEXT, NULL::TEXT, FALSE, NULL::INTEGER, FALSE, TRUE, TRUE),
    (-202610301000103::BIGINT, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', 'boundedContext', '限界上下文', 'String', 'bounded_context', FALSE, TRUE, TRUE, 'INPUT', NULL::TEXT, NULL::TEXT, NULL::TEXT, FALSE, NULL::INTEGER, FALSE, TRUE, TRUE),
    (-202610301000104::BIGINT, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', 'communicationModel', '通信模型', 'String', 'communication_model', FALSE, TRUE, TRUE, 'INPUT', NULL::TEXT, NULL::TEXT, NULL::TEXT, FALSE, NULL::INTEGER, FALSE, TRUE, TRUE),
    (-202610301000105::BIGINT, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', 'pointTerm', '「点」的称呼', 'String', 'point_term', FALSE, TRUE, TRUE, 'INPUT', NULL::TEXT, NULL::TEXT, NULL::TEXT, FALSE, NULL::INTEGER, FALSE, TRUE, TRUE),
    (-202610301000106::BIGINT, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', 'addressTerm', '「地址」的称呼', 'String', 'address_term', FALSE, TRUE, TRUE, 'INPUT', NULL::TEXT, NULL::TEXT, NULL::TEXT, FALSE, NULL::INTEGER, FALSE, TRUE, TRUE),
    (-202610301000107::BIGINT, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', 'description', '协议说明', 'String', 'description', FALSE, TRUE, TRUE, 'TEXTAREA', NULL::TEXT, NULL::TEXT, NULL::TEXT, FALSE, NULL::INTEGER, FALSE, TRUE, TRUE)
) AS seed(id, create_time, update_time, field_code, label, kotlin_type, db_column, required, list_visible, form_visible, form_control, dict_code, default_value, remark, serialized, max_length, natural_key, create_writable, update_writable)
CROSS JOIN (SELECT id AS model_id FROM lowcode_model WHERE model_code = 'iotProtocol') AS protocol
WHERE NOT EXISTS (
    SELECT 1 FROM lowcode_field existing
    WHERE existing.model_id = protocol.model_id AND existing.field_code = seed.field_code
);

-- 3) 对应查询条件：是否内置协议、所属限界上下文。
INSERT INTO lowcode_query (id, create_time, update_time, model_id, order_no, query_code, label, query_logic)
SELECT * FROM (VALUES
    (-202610301000111::BIGINT, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', 40, 'builtin', '是否内置协议。'),
    (-202610301000112::BIGINT, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', 50, 'boundedContext', '所属限界上下文。')
) AS seed(id, create_time, update_time, order_no, query_code, label)
CROSS JOIN (SELECT id AS model_id FROM lowcode_model WHERE model_code = 'iotProtocol') AS protocol
WHERE NOT EXISTS (
    SELECT 1 FROM lowcode_query existing
    WHERE existing.model_id = protocol.model_id AND existing.query_code = seed.query_code
);

INSERT INTO lowcode_query_condition (create_time, update_time, query_id, order_no, field_code, query_operator, value_type, param_name)
SELECT TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', seed.query_id, 1, seed.field_code, 'EQ', 'SINGLE', seed.field_code
FROM (VALUES
    (-202610301000111::BIGINT, 'builtin'),
    (-202610301000112::BIGINT, 'boundedContext')
) AS seed(query_id, field_code)
WHERE EXISTS (SELECT 1 FROM lowcode_query query WHERE query.id = seed.query_id)
  AND NOT EXISTS (
      SELECT 1 FROM lowcode_query_condition existing
      WHERE existing.query_id = seed.query_id AND existing.field_code = seed.field_code
  );

-- 4) 「协议术语字段」模型：一条协议在连接与寻址上使用的术语字段，供组态与接入表单按协议读取。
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
SELECT * FROM (VALUES
    (-202610301000201::BIGINT, 10, 'protocolId', '所属协议', 'Long', 'protocol_id', TRUE, TRUE, TRUE, 'SELECT'),
    (-202610301000202::BIGINT, 20, 'fieldGroup', '字段分组', 'String', 'field_group', TRUE, TRUE, TRUE, 'INPUT'),
    (-202610301000203::BIGINT, 30, 'fieldKey', '字段编码', 'String', 'field_key', TRUE, TRUE, TRUE, 'INPUT'),
    (-202610301000204::BIGINT, 40, 'label', '字段名称', 'String', 'label', TRUE, TRUE, TRUE, 'INPUT'),
    (-202610301000205::BIGINT, 50, 'term', '术语 / 英文名', 'String', 'term', FALSE, TRUE, TRUE, 'INPUT'),
    (-202610301000206::BIGINT, 60, 'dataType', '数据类型', 'String', 'data_type', FALSE, TRUE, TRUE, 'INPUT'),
    (-202610301000207::BIGINT, 70, 'required', '必填', 'Boolean', 'required', TRUE, TRUE, TRUE, 'SWITCH'),
    (-202610301000208::BIGINT, 80, 'defaultValue', '默认值', 'String', 'default_value', FALSE, FALSE, TRUE, 'INPUT'),
    (-202610301000209::BIGINT, 90, 'valueRange', '典型值 / 范围', 'String', 'value_range', FALSE, TRUE, TRUE, 'TEXTAREA'),
    (-202610301000210::BIGINT, 100, 'howToFill', '填写方式', 'String', 'how_to_fill', FALSE, FALSE, TRUE, 'TEXTAREA'),
    (-202610301000211::BIGINT, 110, 'pitfall', '常见坑', 'String', 'pitfall', FALSE, FALSE, TRUE, 'TEXTAREA'),
    (-202610301000212::BIGINT, 120, 'sortNo', '排序', 'Int', 'sort_no', TRUE, TRUE, TRUE, 'INPUT_NUMBER')
) AS seed(id, order_no, field_code, label, kotlin_type, db_column, required, list_visible, form_visible, form_control)
CROSS JOIN (SELECT id AS model_id FROM lowcode_model WHERE model_code = 'iotProtocolField') AS field
WHERE NOT EXISTS (
    SELECT 1 FROM lowcode_field existing
    WHERE existing.model_id = field.model_id AND existing.field_code = seed.field_code
);

INSERT INTO lowcode_relation (
    id, create_time, update_time, model_id, order_no, relation_code, label, relation_type,
    target_model_id, join_column, mapped_by, join_table, dissociate_action,
    required, list_visible, form_visible, create_writable, update_writable
)
SELECT -202610301000301,
       TIMESTAMP '2026-10-16 12:26:36',
       TIMESTAMP '2026-10-16 12:26:36',
       field.id,
       10,
       'protocol',
       '所属协议',
       'MANY_TO_ONE',
       protocol.id,
       'protocol_id',
       NULL, NULL, 'NONE',
       TRUE, FALSE, TRUE, TRUE, TRUE
FROM lowcode_model field
JOIN lowcode_model protocol ON protocol.model_code = 'iotProtocol'
WHERE field.model_code = 'iotProtocolField'
  AND NOT EXISTS (
      SELECT 1 FROM lowcode_relation existing
      WHERE existing.model_id = field.id AND existing.relation_code = 'protocol'
  );

INSERT INTO lowcode_query (id, create_time, update_time, model_id, order_no, query_code, label, query_logic)
SELECT -202610301000401, TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', field.id, 10, 'protocolId', '所属协议。', 'AND'
FROM lowcode_model field
WHERE field.model_code = 'iotProtocolField'
  AND NOT EXISTS (
      SELECT 1 FROM lowcode_query existing
      WHERE existing.model_id = field.id AND existing.query_code = 'protocolId'
  );

INSERT INTO lowcode_query_condition (create_time, update_time, query_id, order_no, field_code, query_operator, value_type, param_name)
SELECT TIMESTAMP '2026-10-16 12:26:36', TIMESTAMP '2026-10-16 12:26:36', query.id, 1, 'protocolId', 'EQ', 'SINGLE', 'protocolId'
FROM lowcode_query query
WHERE query.id = -202610301000401
  AND NOT EXISTS (
      SELECT 1 FROM lowcode_query_condition existing
      WHERE existing.query_id = query.id AND existing.field_code = 'protocolId'
  );
