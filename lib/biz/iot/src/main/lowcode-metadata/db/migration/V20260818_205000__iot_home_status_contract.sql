-- IoT 首页设备状态统计由版本化契约元数据生成路由和响应类型。
INSERT INTO lowcode_api_contract (
    id, contract_code, name, package_name, class_name, path, target_module, status, version,
    description, operations, create_time, update_time
)
VALUES (
    -2026081820501,
    'iotHomeStats',
    'IoT 首页统计服务',
    'site.addzero.biz.iot.stats.contract',
    'IotHomeStatsService',
    '/iot/home',
    ':lib:biz:iot',
    1,
    1,
    '按当前访问租户统计 IoT 设备工作状态。',
    $json$ [
      {
        "operationCode": "getDeviceStatusCount",
        "name": "查询设备状态数量",
        "description": "返回设备总数以及未激活、完全正常、真离线、心跳丢失、数据异常数量。",
        "path": "/iot/home/statusCount",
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
              "total": {"type": "integer", "format": "int64", "description": "设备总数。"},
              "state0": {"type": "integer", "format": "int64", "description": "未激活或未知状态设备数量。"},
              "state1": {"type": "integer", "format": "int64", "description": "完全正常设备数量。"},
              "state2": {"type": "integer", "format": "int64", "description": "真离线设备数量。"},
              "state3": {"type": "integer", "format": "int64", "description": "心跳丢失设备数量。"},
              "state4": {"type": "integer", "format": "int64", "description": "数据异常设备数量。"}
            },
            "required": ["total", "state0", "state1", "state2", "state3", "state4"]
          }
        },
        "responseEnvelope": true
      }
    ]$json$::JSONB,
    TIMESTAMP '2026-08-18 20:50:00',
    TIMESTAMP '2026-08-18 20:50:00'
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

WITH rewritten AS (
    SELECT
        application.id,
        jsonb_agg(
            CASE
                WHEN feature ->> 'targetModule' = ':lib:biz:iot'
                    AND feature ->> 'packageName' = 'site.addzero.biz.iot.stats'
                    THEN feature || jsonb_build_object(
                        'contractCodes', (
                            SELECT jsonb_agg(code ORDER BY code)
                            FROM (
                                SELECT jsonb_array_elements_text(
                                    COALESCE(feature -> 'contractCodes', '[]'::JSONB)
                                ) AS code
                                UNION
                                SELECT 'iotHomeStats'
                            ) contract_code
                        )
                    )
                ELSE feature
            END
            ORDER BY feature ->> 'targetModule', feature ->> 'packageName'
        ) AS features
    FROM application_definition application
    CROSS JOIN LATERAL jsonb_array_elements(
        COALESCE(application.definition -> 'features', '[]'::JSONB)
    ) feature
    WHERE EXISTS (
        SELECT 1
        FROM jsonb_array_elements(COALESCE(application.definition -> 'features', '[]'::JSONB)) candidate
        WHERE candidate ->> 'targetModule' = ':lib:biz:iot'
          AND candidate ->> 'packageName' = 'site.addzero.biz.iot.stats'
    )
    GROUP BY application.id
)
UPDATE application_definition application
SET definition = jsonb_set(application.definition, '{features}', rewritten.features, true),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-18 20:50:00'
FROM rewritten
WHERE application.id = rewritten.id
  AND application.definition -> 'features' IS DISTINCT FROM rewritten.features;
