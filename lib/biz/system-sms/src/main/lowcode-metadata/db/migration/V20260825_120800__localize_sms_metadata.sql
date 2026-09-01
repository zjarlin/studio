UPDATE lowcode_model
SET name = '短信验证码',
    remark = '短信验证码内部存储，不对外暴露 CRUD 操作。',
    route_config = jsonb_set(
        COALESCE(route_config, '{}'::JSONB),
        '{description}',
        to_jsonb('短信验证码内部存储。'::TEXT),
        true
    ),
    update_time = TIMESTAMP '2026-08-25 12:08:00',
    version = version + 1
WHERE model_code = 'authSmsCode';

WITH field_text(model_code, field_code, label) AS (
    VALUES
        ('authSmsCode', 'code', '验证码'),
        ('authSmsCode', 'createIp', '创建 IP'),
        ('authSmsCode', 'mobile', '手机号'),
        ('authSmsCode', 'scene', '验证场景'),
        ('authSmsCode', 'tenantId', '租户编号'),
        ('authSmsCode', 'todayIndex', '当日序号'),
        ('authSmsCode', 'used', '是否已使用'),
        ('authSmsCode', 'usedIp', '使用 IP'),
        ('authSmsCode', 'usedTime', '使用时间'),
        ('smsChannel', 'apiKey', 'API 密钥'),
        ('smsChannel', 'apiSecret', 'API 密钥口令'),
        ('smsChannel', 'callbackUrl', '回调 URL'),
        ('smsChannel', 'code', '渠道编码'),
        ('smsChannel', 'remark', '备注'),
        ('smsChannel', 'signature', '短信签名'),
        ('smsChannel', 'status', '状态'),
        ('smsLog', 'apiReceiveCode', 'API 回执编码'),
        ('smsLog', 'apiReceiveMsg', 'API 回执消息'),
        ('smsLog', 'apiRequestId', 'API 请求编号'),
        ('smsLog', 'apiSendCode', 'API 发送编码'),
        ('smsLog', 'apiSendMsg', 'API 发送消息'),
        ('smsLog', 'apiSerialNo', 'API 流水号'),
        ('smsLog', 'apiTemplateId', 'API 模板编号'),
        ('smsLog', 'channelCode', '渠道编码'),
        ('smsLog', 'mobile', '手机号'),
        ('smsLog', 'receiveStatus', '接收状态'),
        ('smsLog', 'receiveTime', '接收时间'),
        ('smsLog', 'sendStatus', '发送状态'),
        ('smsLog', 'sendTime', '发送时间'),
        ('smsLog', 'templateCode', '模板编码'),
        ('smsLog', 'templateContent', '模板内容'),
        ('smsLog', 'templateParams', '模板参数'),
        ('smsLog', 'templateType', '模板类型'),
        ('smsLog', 'userId', '用户编号'),
        ('smsLog', 'userType', '用户类型'),
        ('smsTemplate', 'apiTemplateId', 'API 模板编号'),
        ('smsTemplate', 'code', '模板编码'),
        ('smsTemplate', 'content', '模板内容'),
        ('smsTemplate', 'name', '模板名称'),
        ('smsTemplate', 'params', '模板参数名'),
        ('smsTemplate', 'remark', '备注'),
        ('smsTemplate', 'status', '状态'),
        ('smsTemplate', 'type', '模板类型')
)
UPDATE lowcode_field field
SET label = field_text.label,
    update_time = TIMESTAMP '2026-08-25 12:08:00'
FROM field_text
JOIN lowcode_model model ON model.model_code = field_text.model_code
WHERE field.model_id = model.id
  AND field.field_code = field_text.field_code;

WITH query_text(model_code, query_code, label) AS (
    VALUES
        ('smsChannel', 'apiKey', 'API 密钥'),
        ('smsChannel', 'apiSecret', 'API 密钥口令'),
        ('smsChannel', 'callbackUrl', '回调 URL'),
        ('smsChannel', 'code', '渠道编码'),
        ('smsChannel', 'remark', '备注'),
        ('smsChannel', 'signature', '短信签名'),
        ('smsChannel', 'status', '状态'),
        ('smsLog', 'apiReceiveCode', 'API 回执编码'),
        ('smsLog', 'apiReceiveMsg', 'API 回执消息'),
        ('smsLog', 'apiRequestId', 'API 请求编号'),
        ('smsLog', 'apiSendCode', 'API 发送编码'),
        ('smsLog', 'apiSendMsg', 'API 发送消息'),
        ('smsLog', 'apiSerialNo', 'API 流水号'),
        ('smsLog', 'apiTemplateId', 'API 模板编号'),
        ('smsLog', 'channelCode', '渠道编码'),
        ('smsLog', 'channelId', '短信渠道编号'),
        ('smsLog', 'mobile', '手机号'),
        ('smsLog', 'receiveStatus', '接收状态'),
        ('smsLog', 'receiveTime', '接收时间'),
        ('smsLog', 'sendStatus', '发送状态'),
        ('smsLog', 'sendTime', '发送时间'),
        ('smsLog', 'templateCode', '模板编码'),
        ('smsLog', 'templateContent', '模板内容'),
        ('smsLog', 'templateId', '短信模板编号'),
        ('smsLog', 'templateType', '模板类型'),
        ('smsLog', 'userId', '用户编号'),
        ('smsLog', 'userType', '用户类型'),
        ('smsTemplate', 'apiTemplateId', 'API 模板编号'),
        ('smsTemplate', 'channelId', '短信渠道编号'),
        ('smsTemplate', 'code', '模板编码'),
        ('smsTemplate', 'content', '模板内容'),
        ('smsTemplate', 'name', '模板名称'),
        ('smsTemplate', 'remark', '备注'),
        ('smsTemplate', 'status', '状态'),
        ('smsTemplate', 'type', '模板类型')
)
UPDATE lowcode_query query
SET label = query_text.label,
    update_time = TIMESTAMP '2026-08-25 12:08:00'
FROM query_text
JOIN lowcode_model model ON model.model_code = query_text.model_code
WHERE query.model_id = model.id
  AND query.query_code = query_text.query_code;

WITH relation_text(model_code, relation_code, label) AS (
    VALUES
        ('smsLog', 'channel', '短信渠道'),
        ('smsLog', 'template', '短信模板'),
        ('smsTemplate', 'channel', '短信渠道')
)
UPDATE lowcode_relation relation
SET label = relation_text.label,
    update_time = TIMESTAMP '2026-08-25 12:08:00'
FROM relation_text
JOIN lowcode_model model ON model.model_code = relation_text.model_code
WHERE relation.model_id = model.id
  AND relation.relation_code = relation_text.relation_code;
