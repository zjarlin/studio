INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, source_model_id,
    selection_mode, excluded_paths, fields, target_module, status, version,
    description, create_time, update_time
)
VALUES (
    -2026081821011,
    'iotDeviceStatusCount',
    '设备状态数量',
    'site.addzero.biz.iot.stats',
    'DeviceStatusCountView',
    'VIEW',
    NULL,
    'EXPLICIT',
    '[]'::JSONB,
    $json$ [
      {"name":"total","sourcePath":"total","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"设备总数。"}},
      {"name":"state0","sourcePath":"state0","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"未激活或未知状态设备数量。"}},
      {"name":"state1","sourcePath":"state1","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"完全正常设备数量。"}},
      {"name":"state2","sourcePath":"state2","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"真离线设备数量。"}},
      {"name":"state3","sourcePath":"state3","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"心跳丢失设备数量。"}},
      {"name":"state4","sourcePath":"state4","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"数据异常设备数量。"}}
    ] $json$::JSONB,
    ':lib:biz:iot',
    1,
    1,
    '设备总数及各工作状态数量。',
    TIMESTAMP '2026-08-18 21:01:00',
    TIMESTAMP '2026-08-18 21:01:00'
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
    version = lowcode_dto.version + 1,
    description = EXCLUDED.description,
    update_time = EXCLUDED.update_time;

UPDATE lowcode_api_contract
SET operations = $json$ [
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
          "schema": {"typeRef": {"dtoCode": "iotDeviceStatusCount"}}
        },
        "responseEnvelope": true
      }
    ] $json$::JSONB,
    version = version + 1,
    update_time = TIMESTAMP '2026-08-18 21:01:00'
WHERE contract_code = 'iotHomeStats';

UPDATE application_definition
SET definition = jsonb_set(
        definition,
        '{features}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN feature ->> 'targetModule' = ':lib:biz:iot'
                        AND feature ->> 'packageName' = 'site.addzero.biz.iot.stats'
                        THEN feature || jsonb_build_object(
                            'dtoCodes', (
                                SELECT jsonb_agg(code ORDER BY code)
                                FROM (
                                    SELECT jsonb_array_elements_text(
                                        COALESCE(feature -> 'dtoCodes', '[]'::JSONB)
                                    ) AS code
                                    UNION
                                    SELECT 'iotDeviceStatusCount'
                                ) dto_code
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
    update_time = TIMESTAMP '2026-08-18 21:01:00'
WHERE EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(definition -> 'features', '[]'::JSONB)) feature
    WHERE feature ->> 'targetModule' = ':lib:biz:iot'
      AND feature ->> 'packageName' = 'site.addzero.biz.iot.stats'
);
