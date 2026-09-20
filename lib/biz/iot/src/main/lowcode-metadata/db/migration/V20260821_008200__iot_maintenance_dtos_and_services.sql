WITH dto_data(id, dto_code, name, class_name, fields, description) AS (
    VALUES
      (-202608210082001, 'iotMaintenanceTaskPageInput', '保养任务分页输入', 'IotMaintenanceTaskPageInput',
       $json$[
         {"name":"keyword","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"taskStatus","nullability":"NULLABLE","kotlinType":{"qualifiedName":"site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus","arguments":[],"nullable":true}},
         {"name":"maintenancePlanId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}},
         {"name":"pageNo","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
         {"name":"pageSize","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}}
       ]$json$::jsonb, '保养任务分页和筛选输入。'),
      (-202608210082002, 'iotMaintenanceTaskCompleteInput', '完成保养任务输入', 'IotMaintenanceTaskCompleteInput',
       $json$[
         {"name":"maintenanceTaskId","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},
         {"name":"version","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
         {"name":"maintenanceResult","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}},
         {"name":"handleContent","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}],"nullable":true}},
         {"name":"images","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}],"nullable":true}},
         {"name":"videos","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}],"nullable":true}}
       ]$json$::jsonb, '完成保养任务时提交的结果和附件。')
)
INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, visibility, source_model_id,
    selection_mode, excluded_paths, fields, annotations, super_types, target_module,
    status, version, description, create_time, update_time
)
SELECT dto_data.id, dto_data.dto_code, dto_data.name, 'site.addzero.biz.iot.maintenance', dto_data.class_name,
       'STRUCTURE', 'PUBLIC', NULL, 'EXPLICIT', '[]'::jsonb, dto_data.fields,
       '[]'::jsonb, '[]'::jsonb, ':lib:biz:iot', 1, 1, dto_data.description,
       TIMESTAMP '2026-08-21 03:10:00', TIMESTAMP '2026-08-21 03:10:00'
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
      (-202608210082101, 'iotMaintenanceApplication', 'IoT 保养应用服务', 'IotMaintenanceService', '保养计划、任务查询和状态流转。',
       $json$[
         {"operationCode":"createPlan","name":"创建保养计划","path":"/iot/maintenance-domain/plan/create","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"plan","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.maintenance.generated.entity.IotMaintenancePlan","arguments":[],"nullable":false}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.maintenance.generated.entity.IotMaintenancePlan","arguments":[],"nullable":false}}}},
         {"operationCode":"deletePlan","name":"删除保养计划","path":"/iot/maintenance-domain/plan/delete","method":"DELETE","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"deletePlans","name":"批量删除保养计划","path":"/iot/maintenance-domain/plan/delete-list","method":"DELETE","implementation":"SERVICE_ONLY","parameters":[{"name":"ids","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}],"nullable":false}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"updatePlanStatus","name":"更新保养计划状态","path":"/iot/maintenance-domain/plan/status","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"status","location":"QUERY","required":true,"schema":{"type":"integer","format":"int32"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"generateDueTasks","name":"生成到期保养任务","path":"/iot/maintenance-domain/task/generate-due","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"integer","format":"int32"}}},
         {"operationCode":"markOverdueTasks","name":"标记逾期保养任务","path":"/iot/maintenance-domain/task/mark-overdue","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"integer","format":"int32"}}},
         {"operationCode":"createTask","name":"创建保养任务","path":"/iot/maintenance-domain/task/create","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"task","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.maintenance.generated.entity.IotMaintenanceTask","arguments":[],"nullable":false}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.maintenance.generated.entity.IotMaintenanceTask","arguments":[],"nullable":false}}}},
         {"operationCode":"upsertTask","name":"保存保养任务","path":"/iot/maintenance-domain/task/upsert","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"task","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.maintenance.generated.entity.IotMaintenanceTask","arguments":[],"nullable":false}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.maintenance.generated.entity.IotMaintenanceTask","arguments":[],"nullable":false}}}},
         {"operationCode":"findTaskPage","name":"分页查询保养任务","path":"/iot/maintenance-domain/task/page","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"query","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"iotMaintenanceTaskPageInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.PageResult","arguments":[{"qualifiedName":"site.addzero.biz.iot.maintenance.generated.entity.IotMaintenanceTask","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"findMyHistory","name":"查询我的保养历史","path":"/iot/maintenance-domain/task/my-history","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"query","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"iotMaintenanceTaskPageInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.PageResult","arguments":[{"qualifiedName":"site.addzero.biz.iot.maintenance.generated.entity.IotMaintenanceTask","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"startTask","name":"开始保养任务","path":"/iot/maintenance-domain/task/start","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"version","location":"QUERY","required":true,"schema":{"type":"integer","format":"int32"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"completeTask","name":"完成保养任务","path":"/iot/maintenance-domain/task/complete","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"command","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"iotMaintenanceTaskCompleteInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}}
       ]$json$::jsonb),
      (-202608210082102, 'iotMaintenanceNotificationPublisher', 'IoT 保养通知发布器', 'IotMaintenanceNotificationPublisher', '向保养角色发布任务消息。',
       $json$[{"operationCode":"publish","name":"发布保养任务通知","path":"/iot/maintenance-domain/notification/publish","method":"POST","implementation":"SERVICE_ONLY","suspending":false,"parameters":[{"name":"task","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.maintenance.generated.entity.IotMaintenanceTask","arguments":[],"nullable":false}}},{"name":"actionText","location":"QUERY","required":true,"schema":{"type":"string"}},{"name":"maintenanceTypeText","location":"QUERY","required":false,"schema":{"type":"string"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"integer","format":"int32"}}}]$json$::jsonb)
)
INSERT INTO lowcode_api_contract (
    id, contract_code, name, package_name, class_name, path, target_module,
    status, version, description, operations, create_time, update_time
)
SELECT contract_data.id, contract_data.contract_code, contract_data.name,
       'site.addzero.biz.iot.maintenance', contract_data.class_name, '/iot/maintenance-domain',
       ':lib:biz:iot', 1, 1, contract_data.description, contract_data.operations,
       TIMESTAMP '2026-08-21 03:10:00', TIMESTAMP '2026-08-21 03:10:00'
FROM contract_data
ON CONFLICT (contract_code) DO UPDATE SET
    name = EXCLUDED.name, package_name = EXCLUDED.package_name, class_name = EXCLUDED.class_name,
    path = EXCLUDED.path, target_module = EXCLUDED.target_module, status = EXCLUDED.status,
    version = EXCLUDED.version, description = EXCLUDED.description,
    operations = EXCLUDED.operations, update_time = EXCLUDED.update_time;

WITH updated AS (
    SELECT application.application_id,
        jsonb_agg(
            CASE WHEN feature.value ->> 'packageName' = 'site.addzero.biz.iot.maintenance'
                      AND feature.value ->> 'targetModule' = ':lib:biz:iot'
                 THEN feature.value || jsonb_build_object(
                    'dtoCodes', COALESCE((SELECT jsonb_agg(code ORDER BY code) FROM (
                        SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'dtoCodes', '[]'::jsonb)) AS code
                        UNION SELECT unnest(ARRAY['iotMaintenanceTaskPageInput', 'iotMaintenanceTaskCompleteInput'])
                    ) codes), '[]'::jsonb),
                    'contractCodes', COALESCE((SELECT jsonb_agg(code ORDER BY code) FROM (
                        SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'contractCodes', '[]'::jsonb)) AS code
                        UNION SELECT unnest(ARRAY['iotMaintenanceApplication', 'iotMaintenanceNotificationPublisher'])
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
    update_time = TIMESTAMP '2026-08-21 03:10:00'
FROM updated
WHERE updated.application_id = application.application_id;
