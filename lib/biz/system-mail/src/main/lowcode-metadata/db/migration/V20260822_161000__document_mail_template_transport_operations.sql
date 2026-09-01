-- 将邮件模板的既有 REST 接口纳入实体路由元数据，传输仍由 MailTemplateController 实现。
UPDATE lowcode_model model
SET route_config = jsonb_set(
        model.route_config,
        '{customOperations}',
        (
            SELECT jsonb_agg(operation ORDER BY operation ->> 'operationCode')
            FROM (
                SELECT operation
                FROM jsonb_array_elements(COALESCE(model.route_config -> 'customOperations', '[]'::JSONB)) operation
                WHERE operation ->> 'operationCode' NOT IN (
                    'createTestMailLog',
                    'findEnabledTemplates'
                )

                UNION ALL

                SELECT operation
                FROM jsonb_array_elements(
                    $json$
                    [
                      {
                        "operationCode": "createTestMailLog",
                        "name": "创建测试邮件记录",
                        "description": "按模板和收件人创建测试邮件发送记录。",
                        "path": "/system/mail-template/send-mail",
                        "method": "POST",
                        "transport": "HTTP",
                        "implementation": "EXISTING_REST",
                        "authenticated": true,
                        "callContext": true,
                        "parameters": [],
                        "requestBody": {
                          "contentType": "application/json",
                          "required": true,
                          "description": "邮件模板编码、模板参数与收件邮箱。",
                          "schema": {"typeRef": {"dtoCode": "mailTemplateSend"}}
                        },
                        "responseBody": {
                          "contentType": "application/json",
                          "required": true,
                          "description": "创建的邮件日志编号。",
                          "schema": {"type": "integer", "format": "int64"}
                        },
                        "responseEnvelope": true
                      },
                      {
                        "operationCode": "findEnabledTemplates",
                        "name": "查询可用邮件模板",
                        "description": "查询当前可用的邮件模板。",
                        "path": "/system/mail-template/simple-list",
                        "method": "GET",
                        "transport": "HTTP",
                        "implementation": "EXISTING_REST",
                        "authenticated": true,
                        "callContext": true,
                        "parameters": [],
                        "requestBody": null,
                        "responseBody": {
                          "contentType": "application/json",
                          "required": true,
                          "description": "当前可用的邮件模板列表。",
                          "schema": {
                            "type": "array",
                            "items": {"typeRef": {"modelCode": "mailTemplate", "dtoCode": ""}}
                          }
                        },
                        "responseEnvelope": true
                      }
                    ]
                    $json$::JSONB
                ) operation
            ) merged_operations
        ),
        true
    ),
    version = model.version + 1,
    update_time = TIMESTAMP '2026-08-22 16:10:00'
WHERE model.model_code = 'mailTemplate';
