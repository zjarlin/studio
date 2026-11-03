-- 故障告警处理与统计由版本化契约生成 Service、Controller 和请求响应类型。
INSERT INTO lowcode_api_contract (
    id, contract_code, name, package_name, class_name, path, target_module, status, version,
    description, operations, create_time, update_time
)
VALUES (
    -2026082017251,
    'iotFaultAlarmOperation',
    'IoT 故障告警操作服务',
    'site.addzero.biz.iot.alarm',
    'IotFaultAlarmOperationService',
    '/iot/fault-alarm',
    ':lib:biz:iot',
    1,
    1,
    '处理故障告警并按当前访问租户统计处理状态。',
    $json$ [
      {
        "operationCode": "process",
        "name": "处理故障告警",
        "description": "记录处理说明和处理人，并把故障告警标记为已处理。",
        "path": "/iot/fault-alarm/process",
        "method": "POST",
        "transport": "HTTP",
        "authenticated": true,
        "callContext": true,
        "parameters": [],
        "requestBody": {
          "contentType": "application/json",
          "required": true,
          "description": "填写故障告警编号、处理说明和可选处理人。",
          "schema": {
            "type": "object",
            "properties": {
              "id": {
                "type": "integer",
                "format": "int64",
                "description": "故障告警编号。"
              },
              "processDescription": {
                "type": "string",
                "description": "处理说明。"
              },
              "processor": {
                "typeRef": {"modelCode": "systemUser", "dtoCode": ""},
                "description": "处理人；未填写时使用当前用户。"
              }
            },
            "required": ["id", "processDescription"]
          }
        },
        "responseBody": {
          "contentType": "application/json",
          "required": true,
          "description": "是否处理成功。",
          "schema": {"type": "boolean"}
        },
        "responseEnvelope": true
      },
      {
        "operationCode": "statistics",
        "name": "统计故障告警",
        "description": "按当前访问租户统计故障告警总数和各处理状态数量。",
        "path": "/iot/fault-alarm/statistics",
        "method": "GET",
        "transport": "HTTP",
        "authenticated": true,
        "callContext": true,
        "parameters": [],
        "requestBody": null,
        "responseBody": {
          "contentType": "application/json",
          "required": true,
          "schema": {
            "type": "object",
            "properties": {
              "totalCount": {"type": "integer", "format": "int64", "description": "故障告警总数。"},
              "pendingCount": {"type": "integer", "format": "int64", "description": "未处理数量。"},
              "processingCount": {"type": "integer", "format": "int64", "description": "处理中数量。"},
              "processedCount": {"type": "integer", "format": "int64", "description": "已处理数量。"}
            },
            "required": ["totalCount", "pendingCount", "processingCount", "processedCount"]
          }
        },
        "responseEnvelope": true
      }
    ] $json$::JSONB,
    TIMESTAMP '2026-08-20 17:25:15',
    TIMESTAMP '2026-08-20 17:25:15'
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

UPDATE application_definition
SET definition = jsonb_set(
        definition,
        '{features}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN feature ->> 'targetModule' = ':lib:biz:iot'
                        AND feature ->> 'packageName' = 'site.addzero.biz.iot.alarm'
                        THEN feature || jsonb_build_object(
                            'contractCodes', (
                                SELECT jsonb_agg(code ORDER BY code)
                                FROM (
                                    SELECT jsonb_array_elements_text(
                                        COALESCE(feature -> 'contractCodes', '[]'::JSONB)
                                    ) AS code
                                    UNION
                                    SELECT 'iotFaultAlarmOperation'
                                ) contract_code
                            )
                        )
                    ELSE feature
                END
                ORDER BY feature ->> 'featureCode'
            )
            FROM jsonb_array_elements(COALESCE(definition -> 'features', '[]'::JSONB)) feature
        ),
        true
    ),
    version = version + 1,
    update_time = TIMESTAMP '2026-08-20 17:25:15'
WHERE EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(definition -> 'features', '[]'::JSONB)) feature
    WHERE feature ->> 'targetModule' = ':lib:biz:iot'
      AND feature ->> 'packageName' = 'site.addzero.biz.iot.alarm'
);
