WITH model_text(model_code, name) AS (
    VALUES
        ('notifyTemplate', '通知模板'),
        ('userMessage', '用户消息')
)
UPDATE lowcode_model model
SET name = model_text.name,
    update_time = TIMESTAMP '2026-08-25 12:06:00',
    version = version + 1
FROM model_text
WHERE model.model_code = model_text.model_code;

WITH field_text(model_code, field_code, label) AS (
    VALUES
        ('notifyTemplate', 'code', '模板编码'),
        ('notifyTemplate', 'content', '模板内容'),
        ('notifyTemplate', 'name', '模板名称'),
        ('notifyTemplate', 'params', '模板参数'),
        ('notifyTemplate', 'remark', '备注'),
        ('notifyTemplate', 'status', '状态'),
        ('userMessage', 'content', '消息内容'),
        ('userMessage', 'params', '消息参数'),
        ('userMessage', 'readStatus', '已读状态'),
        ('userMessage', 'readTime', '已读时间'),
        ('userMessage', 'sourceId', '来源编号'),
        ('userMessage', 'tenantId', '租户编号'),
        ('userMessage', 'title', '消息标题'),
        ('userMessage', 'type', '消息类型'),
        ('userMessage', 'urgentStatus', '紧急程度')
)
UPDATE lowcode_field field
SET label = field_text.label,
    update_time = TIMESTAMP '2026-08-25 12:06:00'
FROM field_text
JOIN lowcode_model model ON model.model_code = field_text.model_code
WHERE field.model_id = model.id
  AND field.field_code = field_text.field_code;

WITH query_text(model_code, query_code, label) AS (
    VALUES
        ('notifyTemplate', 'code', '模板编码'),
        ('notifyTemplate', 'content', '模板内容'),
        ('notifyTemplate', 'name', '模板名称'),
        ('notifyTemplate', 'remark', '备注'),
        ('notifyTemplate', 'status', '状态'),
        ('userMessage', 'content', '消息内容'),
        ('userMessage', 'readStatus', '已读状态'),
        ('userMessage', 'readTime', '已读时间'),
        ('userMessage', 'sourceId', '来源编号'),
        ('userMessage', 'title', '消息标题'),
        ('userMessage', 'type', '消息类型'),
        ('userMessage', 'urgentStatus', '紧急程度')
)
UPDATE lowcode_query query
SET label = query_text.label,
    update_time = TIMESTAMP '2026-08-25 12:06:00'
FROM query_text
JOIN lowcode_model model ON model.model_code = query_text.model_code
WHERE query.model_id = model.id
  AND query.query_code = query_text.query_code;

WITH relation_text(model_code, relation_code, label) AS (
    VALUES
        ('notice', 'depts', '接收部门'),
        ('notice', 'roles', '接收角色'),
        ('notice', 'users', '接收用户'),
        ('userMessage', 'user', '接收用户')
)
UPDATE lowcode_relation relation
SET label = relation_text.label,
    update_time = TIMESTAMP '2026-08-25 12:06:00'
FROM relation_text
JOIN lowcode_model model ON model.model_code = relation_text.model_code
WHERE relation.model_id = model.id
  AND relation.relation_code = relation_text.relation_code;

WITH parameter_text(parameter_name, description) AS (
    VALUES
        ('actorUserId', '操作用户编号。'),
        ('id', '编号。'),
        ('ids', '编号集合。'),
        ('superAdmin', '是否为超级管理员。'),
        ('tenantId', '租户编号。'),
        ('types', '消息类型集合。'),
        ('userId', '用户编号。')
), localized_contract AS (
    SELECT contract.id,
           jsonb_agg(
               CASE
                   WHEN operation.value ? 'parameters' THEN jsonb_set(
                       operation.value,
                       '{parameters}',
                       COALESCE((
                           SELECT jsonb_agg(
                               CASE
                                   WHEN parameter_text.description IS NULL THEN parameter.value
                                   ELSE jsonb_set(
                                       parameter.value,
                                       '{description}',
                                       to_jsonb(parameter_text.description),
                                       true
                                   )
                               END
                               ORDER BY parameter.order_no
                           )
                           FROM jsonb_array_elements(operation.value -> 'parameters')
                                WITH ORDINALITY AS parameter(value, order_no)
                           LEFT JOIN parameter_text
                               ON parameter_text.parameter_name = parameter.value ->> 'name'
                       ), '[]'::JSONB),
                       true
                   )
                   ELSE operation.value
               END
               ORDER BY operation.order_no
           ) AS operations
    FROM lowcode_api_contract contract
    CROSS JOIN jsonb_array_elements(contract.operations)
        WITH ORDINALITY AS operation(value, order_no)
    WHERE contract.contract_code IN ('messageApplication', 'noticePublishing')
    GROUP BY contract.id
)
UPDATE lowcode_api_contract contract
SET operations = localized_contract.operations,
    update_time = TIMESTAMP '2026-08-25 12:06:00'
FROM localized_contract
WHERE contract.id = localized_contract.id;
