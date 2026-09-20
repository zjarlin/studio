WITH dto_data(id, dto_code, name, class_name, kind, fields, description) AS (
    VALUES
      (-202608210083001, 'powerFaultPredictionPageInput', '故障预警分页输入', 'PowerFaultPredictionPageInput', 'STRUCTURE',
       $json$[
         {"name":"deviceKey","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"deviceName","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"categoryId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}},
         {"name":"predictionCode","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"predictionLevel","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"predictionStatus","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"predictionType","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"predictedFaultType","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"algorithmModel","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"predictionContent","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"processStatus","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"predictionTimeStart","nullability":"NULLABLE","kotlinType":{"qualifiedName":"java.time.LocalDateTime","arguments":[],"nullable":true}},
         {"name":"predictionTimeEnd","nullability":"NULLABLE","kotlinType":{"qualifiedName":"java.time.LocalDateTime","arguments":[],"nullable":true}},
         {"name":"pageNo","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
         {"name":"pageSize","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}}
       ]$json$::jsonb, '故障预警分页和筛选输入。'),
      (-202608210083002, 'powerFaultPredictionProcessInput', '完成故障预警处理输入', 'PowerFaultPredictionProcessInput', 'INPUT',
       $json$[{"name":"processDescription","nullability":"NULLABLE","schema":{"type":"string","description":"处理描述。"}}]$json$::jsonb,
       '完成故障预警处理时提交的说明。')
)
INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, visibility, source_model_id,
    selection_mode, excluded_paths, fields, annotations, super_types, target_module,
    status, version, description, create_time, update_time
)
SELECT dto_data.id, dto_data.dto_code, dto_data.name, 'site.addzero.biz.iot.prediction', dto_data.class_name,
       dto_data.kind, 'PUBLIC', NULL, 'EXPLICIT', '[]'::jsonb, dto_data.fields,
       '[]'::jsonb, '[]'::jsonb, ':lib:biz:iot', 1, 1, dto_data.description,
       TIMESTAMP '2026-08-21 03:20:00', TIMESTAMP '2026-08-21 03:20:00'
FROM dto_data
ON CONFLICT (dto_code) DO UPDATE SET
    name = EXCLUDED.name, package_name = EXCLUDED.package_name, class_name = EXCLUDED.class_name,
    kind = EXCLUDED.kind, visibility = EXCLUDED.visibility, source_model_id = EXCLUDED.source_model_id,
    selection_mode = EXCLUDED.selection_mode, excluded_paths = EXCLUDED.excluded_paths,
    fields = EXCLUDED.fields, annotations = EXCLUDED.annotations, super_types = EXCLUDED.super_types,
    target_module = EXCLUDED.target_module, status = EXCLUDED.status, version = EXCLUDED.version,
    description = EXCLUDED.description, update_time = EXCLUDED.update_time;

WITH contract_data(id, contract_code, name, package_name, class_name, path, description, operations) AS (
    VALUES
      (-202608210083101, 'powerFaultPredictionApplication', '故障预警应用服务', 'site.addzero.biz.iot.prediction', 'PowerFaultPredictionApplicationService', '/ai/power/fault-prediction-domain', '故障预警查询和处理状态流转。',
       $json$[
         {"operationCode":"findPage","name":"分页查询故障预警","path":"/ai/power/fault-prediction-domain/page","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"query","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"powerFaultPredictionPageInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.PageResult","arguments":[{"qualifiedName":"site.addzero.biz.iot.prediction.generated.entity.PowerFaultPrediction","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"findDetail","name":"查询故障预警详情","path":"/ai/power/fault-prediction-domain/detail","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.prediction.generated.entity.PowerFaultPrediction","arguments":[],"nullable":false}}}},
         {"operationCode":"startProcessing","name":"开始处理故障预警","path":"/ai/power/fault-prediction-domain/start-processing","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"process","name":"完成故障预警处理","path":"/ai/power/fault-prediction-domain/process","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"command","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"powerFaultPredictionProcessInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}}
       ]$json$::jsonb)
)
INSERT INTO lowcode_api_contract (
    id, contract_code, name, package_name, class_name, path, target_module,
    status, version, description, operations, create_time, update_time
)
SELECT contract_data.id, contract_data.contract_code, contract_data.name, contract_data.package_name,
       contract_data.class_name, contract_data.path, ':lib:biz:iot', 1, 1,
       contract_data.description, contract_data.operations,
       TIMESTAMP '2026-08-21 03:20:00', TIMESTAMP '2026-08-21 03:20:00'
FROM contract_data
ON CONFLICT (contract_code) DO UPDATE SET
    name = EXCLUDED.name, package_name = EXCLUDED.package_name, class_name = EXCLUDED.class_name,
    path = EXCLUDED.path, target_module = EXCLUDED.target_module, status = EXCLUDED.status,
    version = EXCLUDED.version, description = EXCLUDED.description,
    operations = EXCLUDED.operations, update_time = EXCLUDED.update_time;

WITH updated AS (
    SELECT application.application_id,
        jsonb_agg(
            CASE WHEN feature.value ->> 'packageName' = 'site.addzero.biz.iot.prediction'
                      AND feature.value ->> 'targetModule' = ':lib:biz:iot'
                 THEN feature.value || jsonb_build_object(
                    'dtoCodes', COALESCE((SELECT jsonb_agg(code ORDER BY code) FROM (
                        SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'dtoCodes', '[]'::jsonb)) AS code
                        UNION SELECT unnest(ARRAY['powerFaultPredictionPageInput', 'powerFaultPredictionProcessInput'])
                    ) codes), '[]'::jsonb),
                    'contractCodes', COALESCE((SELECT jsonb_agg(code ORDER BY code) FROM (
                        SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'contractCodes', '[]'::jsonb)) AS code
                        UNION SELECT 'powerFaultPredictionApplication'
                    ) codes), '[]'::jsonb)
                 ) ELSE feature.value END
            ORDER BY feature.ordinality
        ) AS features
    FROM application_definition application
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(application.definition -> 'features', '[]'::jsonb))
        WITH ORDINALITY AS feature(value, ordinality)
    GROUP BY application.application_id
)
UPDATE application_definition application
SET definition = jsonb_set(application.definition, '{features}', updated.features, true),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-21 03:20:00'
FROM updated
WHERE updated.application_id = application.application_id;
