-- IoT 功能目录与源码包一一对应。模型、README 和应用功能列表共享这份元数据。
WITH iot_feature_definition(feature) AS (
    VALUES
        (jsonb_build_object(
            'featureCode', 'alarm',
            'name', '故障告警',
            'description', '设备故障告警、处理流程和告警导出。',
            'packageName', 'site.addzero.biz.iot.alarm',
            'targetModule', ':lib:biz:iot',
            'modelCodes', '["iotFaultAlarm"]'::JSONB,
            'contractCodes', '[]'::JSONB
        )),
        (jsonb_build_object(
            'featureCode', 'command',
            'name', '设备命令',
            'description', '设备命令下发记录。',
            'packageName', 'site.addzero.biz.iot.command',
            'targetModule', ':lib:biz:iot',
            'modelCodes', '["iotDeviceCommandLog"]'::JSONB,
            'contractCodes', '[]'::JSONB
        )),
        (jsonb_build_object(
            'featureCode', 'device',
            'name', '设备管理',
            'description', '设备、分类和设备拓扑关系。',
            'packageName', 'site.addzero.biz.iot.device',
            'targetModule', ':lib:biz:iot',
            'modelCodes', '["iotDevice", "iotDeviceCategory", "iotDeviceRelation"]'::JSONB,
            'contractCodes', '[]'::JSONB
        )),
        (jsonb_build_object(
            'featureCode', 'event',
            'name', '设备事件',
            'description', '设备上报事件记录。',
            'packageName', 'site.addzero.biz.iot.event',
            'targetModule', ':lib:biz:iot',
            'modelCodes', '["iotDeviceEvent"]'::JSONB,
            'contractCodes', '[]'::JSONB
        )),
        (jsonb_build_object(
            'featureCode', 'inspection',
            'name', '巡检管理',
            'description', '巡检点位、路线、计划和任务。',
            'packageName', 'site.addzero.biz.iot.inspection',
            'targetModule', ':lib:biz:iot',
            'modelCodes', '["iotPatrolPlan", "iotPatrolPoint", "iotPatrolRoute", "iotPatrolTask"]'::JSONB,
            'contractCodes', '[]'::JSONB
        )),
        (jsonb_build_object(
            'featureCode', 'maintenance',
            'name', '保养管理',
            'description', '设备保养计划和执行任务。',
            'packageName', 'site.addzero.biz.iot.maintenance',
            'targetModule', ':lib:biz:iot',
            'modelCodes', '["iotMaintenancePlan", "iotMaintenanceTask"]'::JSONB,
            'contractCodes', '[]'::JSONB
        )),
        (jsonb_build_object(
            'featureCode', 'prediction',
            'name', '故障预警',
            'description', '设备故障预测和预警处理。',
            'packageName', 'site.addzero.biz.iot.prediction',
            'targetModule', ':lib:biz:iot',
            'modelCodes', '["powerFaultPrediction"]'::JSONB,
            'contractCodes', '[]'::JSONB
        )),
        (jsonb_build_object(
            'featureCode', 'product',
            'name', '产品管理',
            'description', 'IoT 产品和产品分类。',
            'packageName', 'site.addzero.biz.iot.product',
            'targetModule', ':lib:biz:iot',
            'modelCodes', '["iotProduct", "iotProductCategory"]'::JSONB,
            'contractCodes', '[]'::JSONB
        )),
        (jsonb_build_object(
            'featureCode', 'protocol',
            'name', '接入协议',
            'description', '设备接入协议配置。',
            'packageName', 'site.addzero.biz.iot.protocol',
            'targetModule', ':lib:biz:iot',
            'modelCodes', '["iotProtocol"]'::JSONB,
            'contractCodes', '[]'::JSONB
        )),
        (jsonb_build_object(
            'featureCode', 'repair',
            'name', '维修管理',
            'description', '故障上报、维修任务和处理记录。',
            'packageName', 'site.addzero.biz.iot.repair',
            'targetModule', ':lib:biz:iot',
            'modelCodes', '["iotMalfunction", "iotRepairTask", "iotRepairTaskRecord"]'::JSONB,
            'contractCodes', '[]'::JSONB
        )),
        (jsonb_build_object(
            'featureCode', 'rule',
            'name', '规则管理',
            'description', '设备规则和触发条件。',
            'packageName', 'site.addzero.biz.iot.rule',
            'targetModule', ':lib:biz:iot',
            'modelCodes', '["iotRule"]'::JSONB,
            'contractCodes', '[]'::JSONB
        )),
        (jsonb_build_object(
            'featureCode', 'stats',
            'name', '统计看板',
            'description', 'IoT 运行统计和看板聚合。',
            'packageName', 'site.addzero.biz.iot.stats',
            'targetModule', ':lib:biz:iot',
            'modelCodes', '[]'::JSONB,
            'contractCodes', '[]'::JSONB
        )),
        (jsonb_build_object(
            'featureCode', 'thing',
            'name', '物模型',
            'description', '产品属性、服务和事件物模型。',
            'packageName', 'site.addzero.biz.iot.thing',
            'targetModule', ':lib:biz:iot',
            'modelCodes', '["iotThingModel"]'::JSONB,
            'contractCodes', '[]'::JSONB
        )),
        (jsonb_build_object(
            'featureCode', 'threshold',
            'name', '阈值配置',
            'description', '设备指标阈值配置。',
            'packageName', 'site.addzero.biz.iot.threshold',
            'targetModule', ':lib:biz:iot',
            'modelCodes', '["iotThresholdConfig"]'::JSONB,
            'contractCodes', '[]'::JSONB
        )),
        (jsonb_build_object(
            'featureCode', 'workorder',
            'name', '工单模型',
            'description', '保养和维修共享的工单状态模型。',
            'packageName', 'site.addzero.biz.iot.workorder',
            'targetModule', ':lib:biz:iot',
            'modelCodes', '[]'::JSONB,
            'contractCodes', '[]'::JSONB
        ))
), iot_application AS (
    SELECT application.id
    FROM application_definition application
    WHERE EXISTS (
        SELECT 1
        FROM jsonb_array_elements(COALESCE(application.definition -> 'modules', '[]'::JSONB)) module
        WHERE module ->> 'id' = 'iot'
    ) OR EXISTS (
        SELECT 1
        FROM jsonb_array_elements(COALESCE(application.definition -> 'features', '[]'::JSONB)) feature
        WHERE feature ->> 'targetModule' = ':lib:biz:iot'
    )
), rewritten AS (
    SELECT
        application.id,
        jsonb_agg(
            combined.feature
            ORDER BY combined.feature ->> 'targetModule', combined.feature ->> 'packageName'
        ) AS features
    FROM iot_application application
    CROSS JOIN LATERAL (
        SELECT feature
        FROM application_definition definition
        CROSS JOIN LATERAL jsonb_array_elements(
            COALESCE(definition.definition -> 'features', '[]'::JSONB)
        ) item(feature)
        WHERE definition.id = application.id
          AND feature ->> 'targetModule' IS DISTINCT FROM ':lib:biz:iot'

        UNION ALL

        SELECT feature
        FROM iot_feature_definition
    ) combined
    GROUP BY application.id
)
UPDATE application_definition application
SET definition = jsonb_set(application.definition, '{features}', rewritten.features, true),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-18 20:10:00'
FROM rewritten
WHERE application.id = rewritten.id
  AND application.definition -> 'features' IS DISTINCT FROM rewritten.features;
