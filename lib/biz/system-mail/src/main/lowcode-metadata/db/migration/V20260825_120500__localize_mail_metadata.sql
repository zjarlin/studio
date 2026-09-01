WITH model_text(model_code, name) AS (
    VALUES
        ('mailAccount', '邮件账号'),
        ('mailLog', '邮件发送日志'),
        ('mailTemplate', '邮件模板')
)
UPDATE lowcode_model model
SET name = model_text.name,
    update_time = TIMESTAMP '2026-08-25 12:05:00',
    version = version + 1
FROM model_text
WHERE model.model_code = model_text.model_code;

WITH field_text(model_code, field_code, label) AS (
    VALUES
        ('mailAccount', 'host', 'SMTP 服务器地址'),
        ('mailAccount', 'mail', '发件邮箱'),
        ('mailAccount', 'password', '邮箱密码'),
        ('mailAccount', 'port', 'SMTP 服务器端口'),
        ('mailAccount', 'sslEnable', '是否启用 SSL'),
        ('mailAccount', 'starttlsEnable', '是否启用 STARTTLS'),
        ('mailAccount', 'username', '用户名'),
        ('mailLog', 'bccMails', '密送收件人'),
        ('mailLog', 'ccMails', '抄送收件人'),
        ('mailLog', 'content', '邮件正文'),
        ('mailLog', 'fromMail', '发件邮箱'),
        ('mailLog', 'params', '模板参数'),
        ('mailLog', 'sendException', '发送异常'),
        ('mailLog', 'sendMessageId', '发送消息编号'),
        ('mailLog', 'sendStatus', '发送状态'),
        ('mailLog', 'sendTime', '发送时间'),
        ('mailLog', 'title', '邮件标题'),
        ('mailLog', 'toMails', '收件人'),
        ('mailLog', 'userId', '用户编号'),
        ('mailLog', 'userType', '用户类型'),
        ('mailTemplate', 'code', '模板编码'),
        ('mailTemplate', 'content', '模板内容'),
        ('mailTemplate', 'name', '模板名称'),
        ('mailTemplate', 'nickname', '发件人昵称'),
        ('mailTemplate', 'params', '模板参数名'),
        ('mailTemplate', 'remark', '备注'),
        ('mailTemplate', 'status', '状态'),
        ('mailTemplate', 'title', '邮件标题')
)
UPDATE lowcode_field field
SET label = field_text.label,
    update_time = TIMESTAMP '2026-08-25 12:05:00'
FROM field_text
JOIN lowcode_model model ON model.model_code = field_text.model_code
WHERE field.model_id = model.id
  AND field.field_code = field_text.field_code;

WITH query_text(model_code, query_code, label) AS (
    VALUES
        ('mailAccount', 'host', 'SMTP 服务器地址'),
        ('mailAccount', 'mail', '发件邮箱'),
        ('mailAccount', 'password', '邮箱密码'),
        ('mailAccount', 'port', 'SMTP 服务器端口'),
        ('mailAccount', 'sslEnable', '是否启用 SSL'),
        ('mailAccount', 'starttlsEnable', '是否启用 STARTTLS'),
        ('mailAccount', 'username', '用户名'),
        ('mailLog', 'accountId', '邮件账号编号'),
        ('mailLog', 'content', '邮件正文'),
        ('mailLog', 'fromMail', '发件邮箱'),
        ('mailLog', 'sendException', '发送异常'),
        ('mailLog', 'sendMessageId', '发送消息编号'),
        ('mailLog', 'sendStatus', '发送状态'),
        ('mailLog', 'sendTime', '发送时间'),
        ('mailLog', 'templateId', '邮件模板编号'),
        ('mailLog', 'title', '邮件标题'),
        ('mailLog', 'userId', '用户编号'),
        ('mailLog', 'userType', '用户类型'),
        ('mailTemplate', 'accountId', '邮件账号编号'),
        ('mailTemplate', 'code', '模板编码'),
        ('mailTemplate', 'content', '模板内容'),
        ('mailTemplate', 'name', '模板名称'),
        ('mailTemplate', 'nickname', '发件人昵称'),
        ('mailTemplate', 'remark', '备注'),
        ('mailTemplate', 'status', '状态'),
        ('mailTemplate', 'title', '邮件标题')
)
UPDATE lowcode_query query
SET label = query_text.label,
    update_time = TIMESTAMP '2026-08-25 12:05:00'
FROM query_text
JOIN lowcode_model model ON model.model_code = query_text.model_code
WHERE query.model_id = model.id
  AND query.query_code = query_text.query_code;

WITH relation_text(model_code, relation_code, label) AS (
    VALUES
        ('mailLog', 'account', '邮件账号'),
        ('mailLog', 'template', '邮件模板'),
        ('mailTemplate', 'account', '邮件账号')
)
UPDATE lowcode_relation relation
SET label = relation_text.label,
    update_time = TIMESTAMP '2026-08-25 12:05:00'
FROM relation_text
JOIN lowcode_model model ON model.model_code = relation_text.model_code
WHERE relation.model_id = model.id
  AND relation.relation_code = relation_text.relation_code;
