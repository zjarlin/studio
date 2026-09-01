INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, source_model_id,
    selection_mode, excluded_paths, fields, target_module, status, version,
    description, create_time, update_time
)
VALUES (
    -202608202132001,
    'mailTemplateSend',
    '邮件模板发送命令',
    'site.addzero.biz.system.mail',
    'MailTemplateSendCommand',
    'INPUT',
    NULL,
    'EXPLICIT',
    '[]'::JSONB,
    $json$[
      {
        "name":"templateCode",
        "sourcePath":"templateCode",
        "nullability":"NULLABLE",
        "schema":{"type":"string","description":"邮件模板编码。"}
      },
      {
        "name":"mail",
        "sourcePath":"mail",
        "nullability":"NULLABLE",
        "schema":{"type":"string","description":"单个收件邮箱。"}
      },
      {
        "name":"mails",
        "sourcePath":"mails",
        "nullability":"NULLABLE",
        "schema":{"type":"array","items":{"type":"string"},"description":"批量收件邮箱。"}
      },
      {
        "name":"templateParams",
        "sourcePath":"templateParams",
        "nullability":"NULLABLE",
        "schema":{"type":"object","description":"模板参数。"}
      }
    ]$json$::JSONB,
    ':lib:biz:system-mail',
    1,
    1,
    '使用邮件模板发送测试邮件的输入。',
    TIMESTAMP '2026-08-20 21:32:00',
    TIMESTAMP '2026-08-20 21:32:00'
)
ON CONFLICT (dto_code) DO UPDATE SET
    name = EXCLUDED.name,
    package_name = EXCLUDED.package_name,
    class_name = EXCLUDED.class_name,
    kind = EXCLUDED.kind,
    source_model_id = EXCLUDED.source_model_id,
    selection_mode = EXCLUDED.selection_mode,
    excluded_paths = EXCLUDED.excluded_paths,
    fields = EXCLUDED.fields,
    target_module = EXCLUDED.target_module,
    status = EXCLUDED.status,
    version = EXCLUDED.version,
    description = EXCLUDED.description,
    update_time = EXCLUDED.update_time;

INSERT INTO lowcode_api_contract (
    id, contract_code, name, package_name, class_name, path, target_module,
    status, version, description, operations, create_time, update_time
)
VALUES (
    -202608202132002,
    'mailApplication',
    '邮件应用服务',
    'site.addzero.biz.system.mail',
    'MailApplicationService',
    '/system/mail-template',
    ':lib:biz:system-mail',
    1,
    1,
    '查询可用邮件模板并创建测试邮件发送记录。',
    $json$[
      {
        "operationCode":"findEnabledTemplates",
        "name":"查询可用邮件模板",
        "description":"查询当前可用的邮件模板。",
        "path":"/system/mail-template/simple-list",
        "method":"GET",
        "transport":"HTTP",
        "implementation":"SERVICE_ONLY",
        "authenticated":true,
        "callContext":true,
        "parameters":[],
        "requestBody":null,
        "responseBody":{
          "contentType":"application/json",
          "required":true,
          "schema":{"type":"array","items":{"typeRef":{"modelCode":"mailTemplate","dtoCode":""}}}
        },
        "responseEnvelope":true
      },
      {
        "operationCode":"createTestMailLog",
        "name":"创建测试邮件记录",
        "description":"按模板和收件人创建测试邮件发送记录。",
        "path":"/system/mail-template/send-mail",
        "method":"POST",
        "transport":"HTTP",
        "implementation":"SERVICE_ONLY",
        "authenticated":true,
        "callContext":true,
        "parameters":[],
        "requestBody":{
          "contentType":"application/json",
          "required":true,
          "schema":{"typeRef":{"dtoCode":"mailTemplateSend"}}
        },
        "responseBody":{
          "contentType":"application/json",
          "required":true,
          "schema":{"type":"integer","format":"int64"}
        },
        "responseEnvelope":true
      }
    ]$json$::JSONB,
    TIMESTAMP '2026-08-20 21:32:00',
    TIMESTAMP '2026-08-20 21:32:00'
)
ON CONFLICT (contract_code) DO UPDATE SET
    name = EXCLUDED.name,
    package_name = EXCLUDED.package_name,
    class_name = EXCLUDED.class_name,
    path = EXCLUDED.path,
    target_module = EXCLUDED.target_module,
    status = EXCLUDED.status,
    version = EXCLUDED.version,
    description = EXCLUDED.description,
    operations = EXCLUDED.operations,
    update_time = EXCLUDED.update_time;

UPDATE application_definition application
SET definition = jsonb_set(
        application.definition,
        '{features}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN feature.value ->> 'targetModule' = ':lib:biz:system-mail'
                      AND feature.value ->> 'packageName' = 'site.addzero.biz.system.mail'
                    THEN feature.value || jsonb_build_object(
                        'dtoCodes', (
                            SELECT jsonb_agg(code ORDER BY code)
                            FROM (
                                SELECT jsonb_array_elements_text(
                                    COALESCE(feature.value -> 'dtoCodes', '[]'::JSONB)
                                ) AS code
                                UNION
                                SELECT 'mailTemplateSend'
                            ) dto_codes
                        ),
                        'contractCodes', (
                            SELECT jsonb_agg(code ORDER BY code)
                            FROM (
                                SELECT jsonb_array_elements_text(
                                    COALESCE(feature.value -> 'contractCodes', '[]'::JSONB)
                                ) AS code
                                UNION
                                SELECT 'mailApplication'
                            ) contract_codes
                        )
                    )
                    ELSE feature.value
                END
                ORDER BY feature.ordinality
            )
            FROM jsonb_array_elements(application.definition -> 'features')
                WITH ORDINALITY AS feature(value, ordinality)
        ),
        true
    ),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-20 21:32:00'
WHERE EXISTS (
    SELECT 1
    FROM jsonb_array_elements(application.definition -> 'features') feature
    WHERE feature ->> 'targetModule' = ':lib:biz:system-mail'
      AND feature ->> 'packageName' = 'site.addzero.biz.system.mail'
);
