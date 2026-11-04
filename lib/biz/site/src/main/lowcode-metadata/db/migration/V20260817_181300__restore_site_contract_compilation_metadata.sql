INSERT INTO lowcode_api_contract (
    id, contract_code, name, package_name, class_name, path, target_module, status, version,
    description, operations, create_time, update_time
)
VALUES (
    -2026081715201,
    'siteLogin',
    '官网登录服务',
    'site.addzero.biz.site.login.contract',
    'SiteLoginService',
    '/api/public/login',
    ':lib:biz:offcial',
    1,
    1,
    '为官网前端提供管理员账号校验，不签发令牌，也不启用接口鉴权。',
    $json$[
      {
        "operationCode":"login",
        "name":"管理员登录",
        "description":"校验官网前端使用的管理员账号。",
        "path":"/api/public/login",
        "method":"POST",
        "transport":"HTTP",
        "authenticated":false,
        "parameters":[],
        "requestBody":{
          "contentType":"application/json",
          "required":true,
          "description":"管理员登录凭据。",
          "schema":{
            "type":"object",
            "properties":{
              "username":{"type":"string","description":"管理员用户名。"},
              "password":{"type":"string","format":"password","description":"管理员密码。"}
            },
            "required":["username","password"]
          }
        },
        "responseBody":{
          "contentType":"application/json",
          "required":true,
          "description":"登录成功后的管理员基本信息。",
          "schema":{
            "type":"object",
            "properties":{
              "username":{"type":"string","description":"管理员用户名。"},
              "displayName":{"type":"string","description":"管理员显示名称。"},
              "role":{"type":"string","description":"管理员角色标识。"}
            },
            "required":["username","displayName","role"]
          }
        },
        "responseEnvelope":true
      }
    ]$json$::JSONB,
    TIMESTAMP '2026-08-17 15:20:00',
    CURRENT_TIMESTAMP
)
ON CONFLICT (contract_code) DO UPDATE SET
    name = EXCLUDED.name,
    package_name = EXCLUDED.package_name,
    class_name = EXCLUDED.class_name,
    path = EXCLUDED.path,
    target_module = EXCLUDED.target_module,
    status = EXCLUDED.status,
    version = lowcode_api_contract.version + 1,
    description = EXCLUDED.description,
    operations = EXCLUDED.operations,
    update_time = EXCLUDED.update_time;

UPDATE lowcode_api_contract AS contract
SET operations = (
        SELECT jsonb_agg(
            CASE
                WHEN operation ->> 'operationCode' = 'updateCompany' THEN
                    jsonb_set(
                        operation #- '{requestBody,schema,properties,coverUrl}',
                        '{requestBody,schema,properties,coverFileId}',
                        '{"type":"integer","format":"int64"}'::JSONB,
                        true
                    )
                ELSE operation
            END
            ORDER BY ordinal
        )
        FROM jsonb_array_elements(contract.operations) WITH ORDINALITY AS item(operation, ordinal)
    ),
    version = version + 1,
    update_time = CURRENT_TIMESTAMP
WHERE contract_code = 'companyProfile';

UPDATE lowcode_api_contract AS contract
SET operations = (
        SELECT jsonb_agg(
            CASE
                WHEN operation ->> 'operationCode' = 'updateConfig' THEN
                    jsonb_set(
                        operation #- '{requestBody,schema,properties,wechatQrUrl}',
                        '{requestBody,schema,properties,wechatQrFileId}',
                        '{"type":"integer","format":"int64"}'::JSONB,
                        true
                    )
                ELSE operation
            END
            ORDER BY ordinal
        )
        FROM jsonb_array_elements(contract.operations) WITH ORDINALITY AS item(operation, ordinal)
    ),
    version = version + 1,
    update_time = CURRENT_TIMESTAMP
WHERE contract_code = 'siteConfig';
