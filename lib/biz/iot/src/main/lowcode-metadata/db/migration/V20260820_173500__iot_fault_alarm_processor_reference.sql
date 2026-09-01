-- 告警处理请求只暴露处理人编号，不把完整用户实体带入接口契约。
INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, source_model_id,
    selection_mode, excluded_paths, fields, target_module, status, version,
    description, create_time, update_time
)
VALUES (
    -2026082017351,
    'iotFaultAlarmProcessorRef',
    '故障告警处理人引用',
    'site.addzero.biz.iot.alarm',
    'IotFaultAlarmProcessorRef',
    'INPUT',
    NULL,
    'EXPLICIT',
    '[]'::JSONB,
    $json$ [
      {
        "name": "id",
        "sourcePath": "id",
        "nullability": "NON_NULL",
        "schema": {
          "type": "integer",
          "format": "int64",
          "description": "处理人编号。"
        }
      }
    ] $json$::JSONB,
    ':lib:biz:iot',
    1,
    1,
    '故障告警处理请求中的最小处理人引用。',
    TIMESTAMP '2026-08-20 17:35:00',
    TIMESTAMP '2026-08-20 17:35:00'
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

UPDATE lowcode_api_contract contract
SET operations = (
        SELECT jsonb_agg(
            CASE
                WHEN operation ->> 'operationCode' = 'process'
                    THEN jsonb_set(
                        operation,
                        '{requestBody,schema,properties,processor}',
                        $json$
                        {
                          "typeRef": {"dtoCode": "iotFaultAlarmProcessorRef"},
                          "description": "处理人；未填写时使用当前用户。"
                        }
                        $json$::JSONB,
                        false
                    )
                ELSE operation
            END
            ORDER BY operation ->> 'operationCode'
        )
        FROM jsonb_array_elements(contract.operations) operation
    ),
    version = version + 1,
    update_time = TIMESTAMP '2026-08-20 17:35:00'
WHERE contract_code = 'iotFaultAlarmOperation';

UPDATE application_definition application
SET definition = jsonb_set(
        application.definition,
        '{features}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN feature.value ->> 'targetModule' = ':lib:biz:iot'
                        AND feature.value ->> 'packageName' = 'site.addzero.biz.iot.alarm'
                        THEN jsonb_set(
                            feature.value,
                            '{dtoCodes}',
                            (
                                SELECT jsonb_agg(dto_code ORDER BY dto_code)
                                FROM (
                                    SELECT jsonb_array_elements_text(
                                        COALESCE(feature.value -> 'dtoCodes', '[]'::JSONB)
                                    ) AS dto_code
                                    UNION
                                    SELECT 'iotFaultAlarmProcessorRef'
                                ) dto_codes
                            ),
                            true
                        )
                    ELSE feature.value
                END
                ORDER BY feature.ordinality
            )
            FROM jsonb_array_elements(application.definition -> 'features')
                WITH ORDINALITY AS feature(value, ordinality)
        )
    ),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-20 17:35:00'
WHERE EXISTS (
    SELECT 1
    FROM jsonb_array_elements(application.definition -> 'features') feature
    WHERE feature ->> 'targetModule' = ':lib:biz:iot'
      AND feature ->> 'packageName' = 'site.addzero.biz.iot.alarm'
);
