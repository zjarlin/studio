-- 场景联动规则与告警配置由结构化元数据生成实体和标准 CRUD。
INSERT INTO lowcode_model (
    id, create_time, update_time, model_code, name, package_name, class_name, table_name,
    model_type, status, version, target_module, entity_config, dto_definitions, route_config, remark
)
VALUES
    (
        -2026081820401,
        TIMESTAMP '2026-08-18 20:40:00',
        TIMESTAMP '2026-08-18 20:40:00',
        'iotSceneRule',
        'IoT 场景联动规则',
        'site.addzero.biz.iot.rule',
        'IotSceneRule',
        'iot_scene_rule',
        'ENTITY',
        1,
        1,
        ':lib:biz:iot',
        '{"baseModels":["BASE_ENTITY","TENANT","DELETED","STATUS"]}'::JSONB,
        '[]'::JSONB,
        $json$
        {
          "packageName":"site.addzero.biz.iot.rule",
          "qualifiedName":"site.addzero.biz.iot.rule.generated.IotSceneRule",
          "className":"IotSceneRule",
          "description":"设备消息、定时任务与执行动作组成的场景联动规则。",
          "path":"/iot/scene-rule",
          "aliasPaths":[],
          "fetchPaths":[],
          "excludePaths":[],
          "enabledOperations":["CREATE","UPDATE","DELETE","DELETE_LIST","GET","PAGE","SIMPLE_LIST","LIST_BY_CONDITION"],
          "tree":null,
          "excel":null,
          "properties":[],
          "queryFields":[],
          "customOperations":[]
        }$json$::JSONB,
        '由版本化元数据生成场景联动规则实体和 CRUD。'
    ),
    (
        -2026081820402,
        TIMESTAMP '2026-08-18 20:40:00',
        TIMESTAMP '2026-08-18 20:40:00',
        'iotAlertConfig',
        'IoT 告警配置',
        'site.addzero.biz.iot.alarm',
        'IotAlertConfig',
        'iot_alert_config',
        'ENTITY',
        1,
        1,
        ':lib:biz:iot',
        '{"baseModels":["BASE_ENTITY","TENANT","DELETED","STATUS"]}'::JSONB,
        '[]'::JSONB,
        $json$
        {
          "packageName":"site.addzero.biz.iot.alarm",
          "qualifiedName":"site.addzero.biz.iot.alarm.generated.IotAlertConfig",
          "className":"IotAlertConfig",
          "description":"场景规则触发告警时使用的级别、接收人和通知模板配置。",
          "path":"/iot/alert-config",
          "aliasPaths":[],
          "fetchPaths":["sceneRules.id","sceneRules.name","receiveUsers.id","receiveUsers.nickname","receiveUsers.realname","receiveUsers.username"],
          "excludePaths":[],
          "enabledOperations":["CREATE","UPDATE","DELETE","DELETE_LIST","GET","PAGE","SIMPLE_LIST","LIST_BY_CONDITION"],
          "tree":null,
          "excel":null,
          "properties":[],
          "queryFields":[],
          "customOperations":[]
        }$json$::JSONB,
        '由版本化元数据生成告警配置实体、关联和 CRUD。'
    )
ON CONFLICT (model_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    name = EXCLUDED.name,
    package_name = EXCLUDED.package_name,
    class_name = EXCLUDED.class_name,
    table_name = EXCLUDED.table_name,
    model_type = EXCLUDED.model_type,
    status = EXCLUDED.status,
    version = EXCLUDED.version,
    target_module = EXCLUDED.target_module,
    entity_config = EXCLUDED.entity_config,
    dto_definitions = EXCLUDED.dto_definitions,
    route_config = EXCLUDED.route_config,
    remark = EXCLUDED.remark;

WITH field_data(
    model_code, order_no, field_code, label, kotlin_type, db_column,
    required, form_control, dict_code, default_value, serialized, max_length
) AS (
    VALUES
        ('iotSceneRule', 10, 'name', '规则名称', 'String', 'name', true, 'input', NULL, NULL, false, 50),
        ('iotSceneRule', 11, 'description', '规则描述', 'String', 'description', false, 'textarea', NULL, NULL, false, 200),
        ('iotSceneRule', 12, 'lastTriggerTime', '最近触发时间', 'java.time.LocalDateTime', 'last_trigger_time', false, 'datetime', NULL, NULL, false, NULL),
        ('iotSceneRule', 20, 'triggers', '触发器配置', 'List<site.addzero.biz.iot.rule.IotSceneRuleTrigger>', 'triggers', true, 'json-editor', NULL, NULL, true, NULL),
        ('iotSceneRule', 21, 'actions', '执行动作配置', 'List<site.addzero.biz.iot.rule.IotSceneRuleAction>', 'actions', true, 'json-editor', NULL, NULL, true, NULL),
        ('iotAlertConfig', 10, 'name', '配置名称', 'String', 'name', true, 'input', NULL, NULL, false, 100),
        ('iotAlertConfig', 11, 'description', '配置描述', 'String', 'description', false, 'textarea', NULL, NULL, false, 500),
        ('iotAlertConfig', 12, 'level', '告警级别', 'Int', 'level', true, 'select', 'iot_alert_level', NULL, false, NULL),
        ('iotAlertConfig', 20, 'receiveTypes', '接收方式', 'List<Int>', 'receive_types', true, 'multi-select', 'iot_alert_receive_type', NULL, true, NULL),
        ('iotAlertConfig', 21, 'smsTemplateCode', '短信模板编码', 'String', 'sms_template_code', false, 'input', NULL, NULL, false, 100),
        ('iotAlertConfig', 22, 'mailTemplateCode', '邮件模板编码', 'String', 'mail_template_code', false, 'input', NULL, NULL, false, 100),
        ('iotAlertConfig', 23, 'notifyTemplateCode', '站内信模板编码', 'String', 'notify_template_code', false, 'input', NULL, NULL, false, 100)
)
INSERT INTO lowcode_field (
    id, create_time, update_time, model_id, order_no, field_code, label, kotlin_type,
    db_column, required, list_visible, form_visible, form_control, dict_code,
    default_value, serialized, max_length
)
SELECT
    -2026081820420 - row_number() OVER (ORDER BY model.id, field_data.order_no),
    TIMESTAMP '2026-08-18 20:40:00',
    TIMESTAMP '2026-08-18 20:40:00',
    model.id,
    field_data.order_no,
    field_data.field_code,
    field_data.label,
    field_data.kotlin_type,
    field_data.db_column,
    field_data.required,
    true,
    field_data.field_code <> 'lastTriggerTime',
    field_data.form_control,
    field_data.dict_code,
    field_data.default_value,
    field_data.serialized,
    field_data.max_length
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
    dict_code = EXCLUDED.dict_code,
    default_value = EXCLUDED.default_value,
    serialized = EXCLUDED.serialized,
    max_length = EXCLUDED.max_length;

WITH relation_data(
    model_code, order_no, relation_code, label, target_model_code,
    join_table, join_column, inverse_column
) AS (
    VALUES
        ('iotAlertConfig', 100, 'sceneRules', '关联场景联动规则', 'iotSceneRule', 'iot_alert_config_scene_rule', 'alert_config_id', 'scene_rule_id'),
        ('iotAlertConfig', 101, 'receiveUsers', '告警接收人', 'systemUser', 'iot_alert_config_receive_user', 'alert_config_id', 'user_id')
)
INSERT INTO lowcode_relation (
    id, create_time, update_time, model_id, order_no, relation_code, label,
    relation_type, target_model_id, join_table, join_table_join_column,
    join_table_inverse_column, required, list_visible, form_visible
)
SELECT
    -2026081820460 - row_number() OVER (ORDER BY source.id, relation_data.order_no),
    TIMESTAMP '2026-08-18 20:40:00',
    TIMESTAMP '2026-08-18 20:40:00',
    source.id,
    relation_data.order_no,
    relation_data.relation_code,
    relation_data.label,
    'MANY_TO_MANY',
    target.id,
    relation_data.join_table,
    relation_data.join_column,
    relation_data.inverse_column,
    false,
    true,
    true
FROM relation_data
JOIN lowcode_model source ON source.model_code = relation_data.model_code
JOIN lowcode_model target ON target.model_code = relation_data.target_model_code
ON CONFLICT (model_id, relation_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    relation_type = EXCLUDED.relation_type,
    target_model_id = EXCLUDED.target_model_id,
    join_table = EXCLUDED.join_table,
    join_table_join_column = EXCLUDED.join_table_join_column,
    join_table_inverse_column = EXCLUDED.join_table_inverse_column,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible;

WITH query_data(model_code, order_no, query_code, label, field_code, operator, value_type) AS (
    VALUES
        ('iotSceneRule', 10, 'name', '按规则名称查询。', 'name', 'LIKE', 'SINGLE'),
        ('iotSceneRule', 11, 'status', '按规则状态查询。', 'status', 'EQ', 'SINGLE'),
        ('iotSceneRule', 12, 'createTime', '按创建时间查询。', 'createTime', 'TIME_RANGE', 'DATETIME_RANGE'),
        ('iotAlertConfig', 10, 'name', '按配置名称查询。', 'name', 'LIKE', 'SINGLE'),
        ('iotAlertConfig', 11, 'status', '按配置状态查询。', 'status', 'EQ', 'SINGLE'),
        ('iotAlertConfig', 12, 'createTime', '按创建时间查询。', 'createTime', 'TIME_RANGE', 'DATETIME_RANGE')
), inserted_queries AS (
    INSERT INTO lowcode_query (
        id, create_time, update_time, model_id, order_no, query_code, label, query_logic
    )
    SELECT
        -2026081820480 - row_number() OVER (ORDER BY model.id, query_data.order_no),
        TIMESTAMP '2026-08-18 20:40:00',
        TIMESTAMP '2026-08-18 20:40:00',
        model.id,
        query_data.order_no,
        query_data.query_code,
        query_data.label,
        'AND'
    FROM query_data
    JOIN lowcode_model model ON model.model_code = query_data.model_code
    ON CONFLICT (model_id, query_code) DO UPDATE SET
        update_time = EXCLUDED.update_time,
        order_no = EXCLUDED.order_no,
        label = EXCLUDED.label,
        query_logic = EXCLUDED.query_logic
    RETURNING id, model_id, query_code
)
INSERT INTO lowcode_query_condition (
    id, create_time, update_time, query_id, order_no, field_code,
    query_operator, value_type, param_name
)
SELECT
    -2026081820500 - row_number() OVER (ORDER BY query.id),
    TIMESTAMP '2026-08-18 20:40:00',
    TIMESTAMP '2026-08-18 20:40:00',
    query.id,
    1,
    query_data.field_code,
    query_data.operator,
    query_data.value_type,
    query_data.query_code
FROM inserted_queries query
JOIN lowcode_model model ON model.id = query.model_id
JOIN query_data
  ON query_data.model_code = model.model_code
 AND query_data.query_code = query.query_code
ON CONFLICT (query_id, order_no) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    field_code = EXCLUDED.field_code,
    query_operator = EXCLUDED.query_operator,
    value_type = EXCLUDED.value_type,
    param_name = EXCLUDED.param_name;
