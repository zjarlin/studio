WITH dto_data(id, dto_code, name, class_name, fields, description) AS (
    VALUES
      (-202608210084001, 'iotRepairPageInput', '维修分页输入', 'IotRepairPageInput',
       $json$[
         {"name":"keyword","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"taskStatus","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":true}},
         {"name":"malfunctionId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}},
         {"name":"pageNo","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
         {"name":"pageSize","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}}
       ]$json$::jsonb, '维修任务分页和筛选输入。'),
      (-202608210084002, 'iotRepairTaskStatusInput', '维修任务状态输入', 'IotRepairTaskStatusInput',
       $json$[
         {"name":"id","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},
         {"name":"version","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
         {"name":"status","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
         {"name":"handleContent","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"handleFileIds","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"repairImages","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}}
       ]$json$::jsonb, '维修任务状态流转输入。')
)
INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, visibility, source_model_id,
    selection_mode, excluded_paths, fields, annotations, super_types, target_module,
    status, version, description, create_time, update_time
)
SELECT dto_data.id, dto_data.dto_code, dto_data.name, 'site.addzero.biz.iot.repair', dto_data.class_name,
       'STRUCTURE', 'PUBLIC', NULL, 'EXPLICIT', '[]'::jsonb, dto_data.fields,
       '[]'::jsonb, '[]'::jsonb, ':lib:biz:iot', 1, 1, dto_data.description,
       TIMESTAMP '2026-08-21 03:30:00', TIMESTAMP '2026-08-21 03:30:00'
FROM dto_data
ON CONFLICT (dto_code) DO UPDATE SET
    name = EXCLUDED.name, package_name = EXCLUDED.package_name, class_name = EXCLUDED.class_name,
    kind = EXCLUDED.kind, visibility = EXCLUDED.visibility, source_model_id = EXCLUDED.source_model_id,
    selection_mode = EXCLUDED.selection_mode, excluded_paths = EXCLUDED.excluded_paths,
    fields = EXCLUDED.fields, annotations = EXCLUDED.annotations, super_types = EXCLUDED.super_types,
    target_module = EXCLUDED.target_module, status = EXCLUDED.status, version = EXCLUDED.version,
    description = EXCLUDED.description, update_time = EXCLUDED.update_time;

WITH contract_data(id, contract_code, name, class_name, description, operations) AS (
    VALUES
      (-202608210084101, 'iotRepairApplication', 'IoT 维修应用服务', 'IotRepairService', '故障上报、维修任务查询和状态流转。',
       $json$[
         {"operationCode":"createMalfunction","name":"创建故障上报","path":"/iot/repair-domain/malfunction/create","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"entity","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.repair.generated.entity.IotMalfunction","arguments":[],"nullable":false}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.repair.generated.entity.IotMalfunction","arguments":[],"nullable":false}}}},
         {"operationCode":"findMalfunction","name":"查询故障上报","path":"/iot/repair-domain/malfunction/get","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":false,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.repair.generated.entity.IotMalfunction","arguments":[],"nullable":false}}}},
         {"operationCode":"findMalfunctionPage","name":"分页查询故障上报","path":"/iot/repair-domain/malfunction/page","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"query","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"iotRepairPageInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.PageResult","arguments":[{"qualifiedName":"site.addzero.biz.iot.repair.generated.entity.IotMalfunction","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"updateMalfunctionStatus","name":"更新故障上报状态","path":"/iot/repair-domain/malfunction/status","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"status","location":"QUERY","required":true,"schema":{"type":"integer","format":"int32"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"createTask","name":"创建维修任务","path":"/iot/repair-domain/task/create","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"entity","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.repair.generated.entity.IotRepairTask","arguments":[],"nullable":false}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.repair.generated.entity.IotRepairTask","arguments":[],"nullable":false}}}},
         {"operationCode":"findTask","name":"查询维修任务","path":"/iot/repair-domain/task/get","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":false,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.repair.generated.entity.IotRepairTask","arguments":[],"nullable":false}}}},
         {"operationCode":"findTaskPage","name":"分页查询维修任务","path":"/iot/repair-domain/task/page","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"query","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"iotRepairPageInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.PageResult","arguments":[{"qualifiedName":"site.addzero.biz.iot.repair.generated.entity.IotRepairTask","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"findMyHistory","name":"查询我的维修历史","path":"/iot/repair-domain/task/my-history","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"query","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"iotRepairPageInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.PageResult","arguments":[{"qualifiedName":"site.addzero.biz.iot.repair.generated.entity.IotRepairTask","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"updateTaskStatus","name":"更新维修任务状态","path":"/iot/repair-domain/task/status","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"command","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"iotRepairTaskStatusInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}}
       ]$json$::jsonb),
      (-202608210084102, 'iotRepairNotificationPublisher', 'IoT 维修通知发布器', 'IotRepairNotificationPublisher', '通过消息中心发布维修任务通知。',
       $json$[{"operationCode":"publish","name":"发布维修任务通知","path":"/iot/repair-domain/notification/publish","method":"POST","implementation":"SERVICE_ONLY","suspending":false,"parameters":[{"name":"task","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.repair.generated.entity.IotRepairTask","arguments":[],"nullable":false}}},{"name":"status","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus","arguments":[],"nullable":false}}},{"name":"actionText","location":"QUERY","required":true,"schema":{"type":"string"}},{"name":"handleContent","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"handleTime","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"java.time.LocalDateTime","arguments":[],"nullable":false}}},{"name":"operatorName","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"dispatcherName","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":false,"schema":{"type":"integer","format":"int64"}}}]$json$::jsonb)
)
INSERT INTO lowcode_api_contract (
    id, contract_code, name, package_name, class_name, path, target_module,
    status, version, description, operations, create_time, update_time
)
SELECT contract_data.id, contract_data.contract_code, contract_data.name,
       'site.addzero.biz.iot.repair', contract_data.class_name, '/iot/repair-domain',
       ':lib:biz:iot', 1, 1, contract_data.description, contract_data.operations,
       TIMESTAMP '2026-08-21 03:30:00', TIMESTAMP '2026-08-21 03:30:00'
FROM contract_data
ON CONFLICT (contract_code) DO UPDATE SET
    name = EXCLUDED.name, package_name = EXCLUDED.package_name, class_name = EXCLUDED.class_name,
    path = EXCLUDED.path, target_module = EXCLUDED.target_module, status = EXCLUDED.status,
    version = EXCLUDED.version, description = EXCLUDED.description,
    operations = EXCLUDED.operations, update_time = EXCLUDED.update_time;

WITH updated AS (
    SELECT application.application_id,
        jsonb_agg(
            CASE WHEN feature.value ->> 'packageName' = 'site.addzero.biz.iot.repair'
                      AND feature.value ->> 'targetModule' = ':lib:biz:iot'
                 THEN feature.value || jsonb_build_object(
                    'dtoCodes', COALESCE((SELECT jsonb_agg(code ORDER BY code) FROM (
                        SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'dtoCodes', '[]'::jsonb)) AS code
                        UNION SELECT unnest(ARRAY['iotRepairPageInput', 'iotRepairTaskStatusInput'])
                    ) codes), '[]'::jsonb),
                    'contractCodes', COALESCE((SELECT jsonb_agg(code ORDER BY code) FROM (
                        SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'contractCodes', '[]'::jsonb)) AS code
                        UNION SELECT unnest(ARRAY['iotRepairApplication', 'iotRepairNotificationPublisher'])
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
    update_time = TIMESTAMP '2026-08-21 03:30:00'
FROM updated
WHERE updated.application_id = application.application_id;
