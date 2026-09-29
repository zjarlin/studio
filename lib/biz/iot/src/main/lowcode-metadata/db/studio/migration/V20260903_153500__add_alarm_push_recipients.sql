INSERT INTO ${studioSchema}.lowcode_model (
    id,
    create_time,
    update_time,
    feature_id,
    model_code,
    name,
    class_name,
    table_name,
    model_type,
    status,
    version,
    remark,
    entity_config,
    route_config
)
VALUES (
    -20260903153501,
    TIMESTAMP '2026-09-03 15:35:00',
    TIMESTAMP '2026-09-03 15:35:00',
    (
        SELECT feature.id
        FROM ${studioSchema}.library_feature feature
        INNER JOIN ${studioSchema}.lowcode_definition definition ON definition.id = feature.library_id
        WHERE definition.code = '${contributorId}'
          AND feature.feature_code = 'alarm'
    ),
    'iotPushRecipient',
    '推送人',
    'IotPushRecipient',
    'iot_push_recipient',
    'ENTITY',
    1,
    1,
    '邮件和短信告警的来源无关联系人。',
    '{"baseModels":["BASE_ENTITY","TENANT","DELETED","STATUS"]}'::JSONB,
    $json$
    {
      "className":"IotPushRecipient",
      "description":"告警邮件和短信的推送人。",
      "path":"/iot/push-recipient",
      "generateController":true,
      "aliasPaths":[],
      "fetchPaths":[],
      "excludePaths":[],
      "enabledOperations":["CREATE","UPDATE","DELETE","DELETE_LIST","GET","PAGE","SIMPLE_LIST","LIST_BY_CONDITION"],
      "properties":[],
      "queryFields":[],
      "customOperations":[]
    }
    $json$::JSONB
);

INSERT INTO ${studioSchema}.lowcode_field (
    id,
    create_time,
    update_time,
    model_id,
    order_no,
    field_code,
    label,
    kotlin_type,
    db_column,
    required,
    list_visible,
    form_visible,
    form_control,
    serialized,
    max_length
)
VALUES
    (-20260903153511, TIMESTAMP '2026-09-03 15:35:00', TIMESTAMP '2026-09-03 15:35:00', -20260903153501, 10, 'name', '姓名', 'String', 'name', TRUE, TRUE, TRUE, 'input', FALSE, 100),
    (-20260903153512, TIMESTAMP '2026-09-03 15:35:00', TIMESTAMP '2026-09-03 15:35:00', -20260903153501, 20, 'email', '邮箱', 'String', 'email', TRUE, TRUE, TRUE, 'input', FALSE, 100),
    (-20260903153513, TIMESTAMP '2026-09-03 15:35:00', TIMESTAMP '2026-09-03 15:35:00', -20260903153501, 30, 'mobile', '手机号', 'String', 'mobile', TRUE, TRUE, TRUE, 'input', FALSE, 32);

INSERT INTO ${studioSchema}.lowcode_query (
    id,
    create_time,
    update_time,
    model_id,
    order_no,
    query_code,
    label,
    query_logic
)
VALUES
    (-20260903153521, TIMESTAMP '2026-09-03 15:35:00', TIMESTAMP '2026-09-03 15:35:00', -20260903153501, 10, 'name', '按姓名查询。', 'AND'),
    (-20260903153522, TIMESTAMP '2026-09-03 15:35:00', TIMESTAMP '2026-09-03 15:35:00', -20260903153501, 20, 'email', '按邮箱查询。', 'AND'),
    (-20260903153523, TIMESTAMP '2026-09-03 15:35:00', TIMESTAMP '2026-09-03 15:35:00', -20260903153501, 30, 'mobile', '按手机号查询。', 'AND'),
    (-20260903153524, TIMESTAMP '2026-09-03 15:35:00', TIMESTAMP '2026-09-03 15:35:00', -20260903153501, 40, 'status', '按状态查询。', 'AND'),
    (-20260903153525, TIMESTAMP '2026-09-03 15:35:00', TIMESTAMP '2026-09-03 15:35:00', -20260903153501, 50, 'createTime', '按创建时间查询。', 'AND');

INSERT INTO ${studioSchema}.lowcode_query_condition (
    id,
    create_time,
    update_time,
    query_id,
    order_no,
    field_code,
    query_operator,
    value_type,
    param_name
)
VALUES
    (-20260903153531, TIMESTAMP '2026-09-03 15:35:00', TIMESTAMP '2026-09-03 15:35:00', -20260903153521, 1, 'name', 'LIKE', 'SINGLE', 'name'),
    (-20260903153532, TIMESTAMP '2026-09-03 15:35:00', TIMESTAMP '2026-09-03 15:35:00', -20260903153522, 1, 'email', 'LIKE', 'SINGLE', 'email'),
    (-20260903153533, TIMESTAMP '2026-09-03 15:35:00', TIMESTAMP '2026-09-03 15:35:00', -20260903153523, 1, 'mobile', 'LIKE', 'SINGLE', 'mobile'),
    (-20260903153534, TIMESTAMP '2026-09-03 15:35:00', TIMESTAMP '2026-09-03 15:35:00', -20260903153524, 1, 'status', 'EQ', 'SINGLE', 'status'),
    (-20260903153535, TIMESTAMP '2026-09-03 15:35:00', TIMESTAMP '2026-09-03 15:35:00', -20260903153525, 1, 'createTime', 'TIME_RANGE', 'DATETIME_RANGE', 'createTime');

DELETE FROM ${studioSchema}.lowcode_relation
WHERE model_id = (SELECT id FROM ${studioSchema}.lowcode_model WHERE model_code = 'iotAlertConfig')
  AND relation_code = 'receiveUsers';

INSERT INTO ${studioSchema}.lowcode_relation (
    id,
    create_time,
    update_time,
    model_id,
    order_no,
    relation_code,
    label,
    relation_type,
    target_model_id,
    join_table,
    join_table_join_column,
    join_table_inverse_column,
    required,
    list_visible,
    form_visible
)
VALUES (
    -20260903153541,
    TIMESTAMP '2026-09-03 15:35:00',
    TIMESTAMP '2026-09-03 15:35:00',
    (SELECT id FROM ${studioSchema}.lowcode_model WHERE model_code = 'iotAlertConfig'),
    101,
    'pushRecipients',
    '推送人',
    'MANY_TO_MANY',
    -20260903153501,
    'iot_alert_config_push_recipient',
    'alert_config_id',
    'push_recipient_id',
    FALSE,
    TRUE,
    TRUE
);

UPDATE ${studioSchema}.lowcode_model
SET update_time = TIMESTAMP '2026-09-03 15:35:00',
    version = version + 1,
    route_config = jsonb_set(
        jsonb_set(
            route_config,
            '{description}',
            '"场景规则触发告警时使用的级别、推送人和通知模板配置。"'::JSONB
        ),
        '{fetchPaths}',
        '["pushRecipients.id","pushRecipients.name","pushRecipients.email","pushRecipients.mobile","pushRecipients.status","sceneRules.id","sceneRules.name"]'::JSONB
    )
WHERE model_code = 'iotAlertConfig';
