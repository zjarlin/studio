ALTER TABLE lowcode_dto
    ADD COLUMN IF NOT EXISTS super_types JSONB NOT NULL DEFAULT '[]'::JSONB;

WITH dto_data(id, dto_code, name, package_name, class_name, kind, visibility, fields, description) AS (
    VALUES
      (-202608210081001, 'iotPatrolTaskPageInput', '巡检任务分页输入', 'site.addzero.biz.iot.inspection', 'IotPatrolTaskPageInput', 'STRUCTURE', 'PUBLIC',
       $json$[
         {"name":"keyword","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"taskNo","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"title","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"projectId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}},
         {"name":"deviceId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}},
         {"name":"status","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":true}},
         {"name":"handlerId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}},
         {"name":"handlerName","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"patrolRouteId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}},
         {"name":"patrolPlanId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}},
         {"name":"locationName","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"createTimeStart","nullability":"NULLABLE","kotlinType":{"qualifiedName":"java.time.LocalDateTime","arguments":[],"nullable":true}},
         {"name":"createTimeEnd","nullability":"NULLABLE","kotlinType":{"qualifiedName":"java.time.LocalDateTime","arguments":[],"nullable":true}},
         {"name":"pageNo","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}},
         {"name":"pageSize","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Int","arguments":[],"nullable":false}}
       ]$json$::jsonb, '巡检任务分页和筛选输入。'),
      (-202608210081002, 'updatePatrolRoutePointsInput', '更新巡检路线点位输入', 'site.addzero.biz.iot.inspection', 'UpdatePatrolRoutePointsInput', 'INPUT', 'PUBLIC',
       $json$[
         {"name":"routeId","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"巡检路线编号。"}},
         {"name":"pointIds","nullability":"NON_NULL","schema":{"type":"array","items":{"type":"integer","format":"int64"},"description":"巡检点编号。"}}
       ]$json$::jsonb, '更新巡检路线关联点位的输入。')
)
INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, visibility, source_model_id,
    selection_mode, excluded_paths, fields, annotations, super_types, target_module,
    status, version, description, create_time, update_time
)
SELECT dto_data.id, dto_data.dto_code, dto_data.name, dto_data.package_name, dto_data.class_name,
       dto_data.kind, dto_data.visibility, NULL, 'EXPLICIT', '[]'::jsonb, dto_data.fields,
       '[]'::jsonb, '[]'::jsonb, ':lib:biz:iot', 1, 1, dto_data.description,
       TIMESTAMP '2026-08-21 03:00:00', TIMESTAMP '2026-08-21 03:00:00'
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
      (-202608210081101, 'iotPatrolPlanApplication', '巡检计划应用服务', 'IotPatrolPlanApplicationService', '生成巡检计划编号和巡检任务。',
       $json$[
         {"operationCode":"create","name":"创建巡检计划","path":"/iot/inspection-domain/plan/create","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"plan","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolPlan","arguments":[],"nullable":false}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolPlan","arguments":[],"nullable":false}}}},
         {"operationCode":"upsert","name":"保存巡检计划","path":"/iot/inspection-domain/plan/upsert","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"plan","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolPlan","arguments":[],"nullable":false}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolPlan","arguments":[],"nullable":false}}}},
         {"operationCode":"generateTask","name":"生成巡检任务","path":"/iot/inspection-domain/plan/generate-task","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"integer","format":"int64"}}}
       ]$json$::jsonb),
      (-202608210081102, 'iotPatrolPointApplication', '巡检点应用服务', 'IotPatrolPointApplicationService', '生成巡检点编号并保存巡检点。',
       $json$[
         {"operationCode":"create","name":"创建巡检点","path":"/iot/inspection-domain/point/create","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"point","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolPoint","arguments":[],"nullable":false}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolPoint","arguments":[],"nullable":false}}}},
         {"operationCode":"upsert","name":"保存巡检点","path":"/iot/inspection-domain/point/upsert","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"point","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolPoint","arguments":[],"nullable":false}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolPoint","arguments":[],"nullable":false}}}}
       ]$json$::jsonb),
      (-202608210081103, 'iotPatrolRouteApplication', '巡检路线应用服务', 'IotPatrolRouteApplicationService', '生成巡检路线编号并维护路线点位。',
       $json$[
         {"operationCode":"create","name":"创建巡检路线","path":"/iot/inspection-domain/route/create","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"route","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolRoute","arguments":[],"nullable":false}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolRoute","arguments":[],"nullable":false}}}},
         {"operationCode":"upsert","name":"保存巡检路线","path":"/iot/inspection-domain/route/upsert","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"route","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolRoute","arguments":[],"nullable":false}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolRoute","arguments":[],"nullable":false}}}},
         {"operationCode":"findPoints","name":"查询路线点位","path":"/iot/inspection-domain/route/points","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"routeId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolPoint","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"updatePoints","name":"更新路线点位","path":"/iot/inspection-domain/route/points","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"routeId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"pointIds","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}],"nullable":false}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}}
       ]$json$::jsonb),
      (-202608210081104, 'iotPatrolTaskApplication', '巡检任务应用服务', 'IotPatrolTaskApplicationService', '巡检任务查询和状态流转。',
       $json$[
         {"operationCode":"create","name":"创建巡检任务","path":"/iot/inspection-domain/task/create","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"task","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolTask","arguments":[],"nullable":false}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolTask","arguments":[],"nullable":false}}}},
         {"operationCode":"upsert","name":"保存巡检任务","path":"/iot/inspection-domain/task/upsert","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"task","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolTask","arguments":[],"nullable":false}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolTask","arguments":[],"nullable":false}}}},
         {"operationCode":"findPage","name":"分页查询巡检任务","path":"/iot/inspection-domain/task/page","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"query","location":"QUERY","required":true,"schema":{"typeRef":{"dtoCode":"iotPatrolTaskPageInput"}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.PageResult","arguments":[{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolTask","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"statistics","name":"统计巡检任务","path":"/iot/inspection-domain/task/statistics","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"projectId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}},{"name":"deviceId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}},{"name":"createTimeStart","location":"QUERY","required":false,"schema":{"kotlinType":{"qualifiedName":"java.time.LocalDateTime","arguments":[],"nullable":true}}},{"name":"createTimeEnd","location":"QUERY","required":false,"schema":{"kotlinType":{"qualifiedName":"java.time.LocalDateTime","arguments":[],"nullable":true}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"kotlin.collections.Map","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false},{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"start","name":"开始巡检任务","path":"/iot/inspection-domain/task/start","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
         {"operationCode":"complete","name":"完成巡检任务","path":"/iot/inspection-domain/task/complete","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"task","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.biz.iot.inspection.generated.entity.IotPatrolTask","arguments":[],"nullable":false}}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}}
       ]$json$::jsonb)
)
INSERT INTO lowcode_api_contract (
    id, contract_code, name, package_name, class_name, path, target_module,
    status, version, description, operations, create_time, update_time
)
SELECT contract_data.id, contract_data.contract_code, contract_data.name,
       'site.addzero.biz.iot.inspection', contract_data.class_name, '/iot/inspection-domain',
       ':lib:biz:iot', 1, 1, contract_data.description, contract_data.operations,
       TIMESTAMP '2026-08-21 03:00:00', TIMESTAMP '2026-08-21 03:00:00'
FROM contract_data
ON CONFLICT (contract_code) DO UPDATE SET
    name = EXCLUDED.name, package_name = EXCLUDED.package_name, class_name = EXCLUDED.class_name,
    path = EXCLUDED.path, target_module = EXCLUDED.target_module, status = EXCLUDED.status,
    version = EXCLUDED.version, description = EXCLUDED.description,
    operations = EXCLUDED.operations, update_time = EXCLUDED.update_time;

WITH updated AS (
    SELECT application.application_id,
        jsonb_agg(
            CASE WHEN feature.value ->> 'packageName' = 'site.addzero.biz.iot.inspection'
                      AND feature.value ->> 'targetModule' = ':lib:biz:iot'
                 THEN feature.value || jsonb_build_object(
                    'dtoCodes', COALESCE((SELECT jsonb_agg(code ORDER BY code) FROM (
                        SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'dtoCodes', '[]'::jsonb)) AS code
                        UNION SELECT unnest(ARRAY['iotPatrolTaskPageInput', 'updatePatrolRoutePointsInput'])
                    ) codes), '[]'::jsonb),
                    'contractCodes', COALESCE((SELECT jsonb_agg(code ORDER BY code) FROM (
                        SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'contractCodes', '[]'::jsonb)) AS code
                        UNION SELECT unnest(ARRAY['iotPatrolPlanApplication', 'iotPatrolPointApplication', 'iotPatrolRouteApplication', 'iotPatrolTaskApplication'])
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
    update_time = TIMESTAMP '2026-08-21 03:00:00'
FROM updated
WHERE updated.application_id = application.application_id;
