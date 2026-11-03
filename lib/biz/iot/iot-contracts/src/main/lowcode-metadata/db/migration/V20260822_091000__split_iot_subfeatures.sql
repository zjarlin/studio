WITH child_features(feature) AS (
    SELECT jsonb_array_elements($json$[
      {"featureCode":"inspection.plan","name":"巡检计划","description":"巡检计划和任务生成。","packageName":"site.addzero.biz.iot.inspection.plan"},
      {"featureCode":"inspection.point","name":"巡检点位","description":"巡检点位和设备检查位置。","packageName":"site.addzero.biz.iot.inspection.point"},
      {"featureCode":"inspection.route","name":"巡检路线","description":"巡检路线和路线点位。","packageName":"site.addzero.biz.iot.inspection.route"},
      {"featureCode":"inspection.task","name":"巡检任务","description":"巡检任务查询、执行和状态流转。","packageName":"site.addzero.biz.iot.inspection.task"},
      {"featureCode":"maintenance.task","name":"保养任务","description":"设备保养任务和执行记录。","packageName":"site.addzero.biz.iot.maintenance.task"},
      {"featureCode":"repair.task","name":"维修任务","description":"维修任务、处理记录和任务通知。","packageName":"site.addzero.biz.iot.repair.task"}
    ]$json$::JSONB)
), current_features AS (
    SELECT library.id AS library_id, feature.value AS feature
    FROM library_definition library
    JOIN lowcode_definition definition ON definition.id = library.id
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(library.spec -> 'features', '[]'::JSONB)) feature(value)
    WHERE definition.code = 'iot'
      AND feature.value ->> 'packageName' NOT IN (SELECT child.feature ->> 'packageName' FROM child_features child)
), merged_features AS (
    SELECT library_id, feature FROM current_features
    UNION ALL
    SELECT definition.id, child.feature
    FROM lowcode_definition definition
    CROSS JOIN child_features child
    WHERE definition.code = 'iot'
), grouped_features AS (
    SELECT library_id, jsonb_agg(feature ORDER BY feature ->> 'packageName') AS features
    FROM merged_features
    GROUP BY library_id
)
UPDATE library_definition library
SET spec = jsonb_set(
    jsonb_set(library.spec, '{schemaVersion}', '2'::JSONB, true),
    '{features}',
    grouped.features,
    true
)
FROM grouped_features grouped
WHERE library.id = grouped.library_id;

UPDATE lowcode_model
SET package_name = CASE model_code
        WHEN 'iotPatrolPlan' THEN 'site.addzero.biz.iot.inspection.plan'
        WHEN 'iotPatrolPoint' THEN 'site.addzero.biz.iot.inspection.point'
        WHEN 'iotPatrolRoute' THEN 'site.addzero.biz.iot.inspection.route'
        WHEN 'iotPatrolTask' THEN 'site.addzero.biz.iot.inspection.task'
        WHEN 'iotMaintenanceTask' THEN 'site.addzero.biz.iot.maintenance.task'
        WHEN 'iotRepairTask' THEN 'site.addzero.biz.iot.repair.task'
        WHEN 'iotRepairTaskRecord' THEN 'site.addzero.biz.iot.repair.task'
        ELSE package_name
    END,
    update_time = TIMESTAMP '2026-08-22 09:10:00'
WHERE model_code IN (
    'iotPatrolPlan', 'iotPatrolPoint', 'iotPatrolRoute', 'iotPatrolTask',
    'iotMaintenanceTask', 'iotRepairTask', 'iotRepairTaskRecord'
);

UPDATE lowcode_dto
SET package_name = CASE dto_code
        WHEN 'iotPatrolTaskPageInput' THEN 'site.addzero.biz.iot.inspection.task'
        WHEN 'updatePatrolRoutePointsInput' THEN 'site.addzero.biz.iot.inspection.route'
        WHEN 'iotMaintenanceTaskPageInput' THEN 'site.addzero.biz.iot.maintenance.task'
        WHEN 'iotMaintenanceTaskCompleteInput' THEN 'site.addzero.biz.iot.maintenance.task'
        WHEN 'iotRepairTaskStatusInput' THEN 'site.addzero.biz.iot.repair.task'
        ELSE package_name
    END,
    update_time = TIMESTAMP '2026-08-22 09:10:00'
WHERE dto_code IN (
    'iotPatrolTaskPageInput', 'updatePatrolRoutePointsInput',
    'iotMaintenanceTaskPageInput', 'iotMaintenanceTaskCompleteInput',
    'iotRepairTaskStatusInput'
);

UPDATE lowcode_api_contract
SET package_name = CASE contract_code
        WHEN 'iotPatrolPlanApplication' THEN 'site.addzero.biz.iot.inspection.plan'
        WHEN 'iotPatrolPointApplication' THEN 'site.addzero.biz.iot.inspection.point'
        WHEN 'iotPatrolRouteApplication' THEN 'site.addzero.biz.iot.inspection.route'
        WHEN 'iotPatrolTaskApplication' THEN 'site.addzero.biz.iot.inspection.task'
        WHEN 'iotMaintenanceNotificationPublisher' THEN 'site.addzero.biz.iot.maintenance.task'
        WHEN 'iotRepairNotificationPublisher' THEN 'site.addzero.biz.iot.repair.task'
        ELSE package_name
    END,
    update_time = TIMESTAMP '2026-08-22 09:10:00'
WHERE contract_code IN (
    'iotPatrolPlanApplication', 'iotPatrolPointApplication',
    'iotPatrolRouteApplication', 'iotPatrolTaskApplication',
    'iotMaintenanceNotificationPublisher', 'iotRepairNotificationPublisher'
);

UPDATE lowcode_field
SET kotlin_type = replace(
        replace(
            replace(kotlin_type,
                'site.addzero.biz.iot.inspection.generated.entity.IotPatrolTask',
                'site.addzero.biz.iot.inspection.task.generated.entity.IotPatrolTask'),
            'site.addzero.biz.iot.maintenance.generated.entity.IotMaintenanceTask',
            'site.addzero.biz.iot.maintenance.task.generated.entity.IotMaintenanceTask'),
        'site.addzero.biz.iot.repair.generated.entity.IotRepairTaskRecord',
        'site.addzero.biz.iot.repair.task.generated.entity.IotRepairTaskRecord')
WHERE kotlin_type LIKE 'site.addzero.biz.iot.%';

UPDATE lowcode_api_contract
SET operations = replace(
    replace(
    replace(
    replace(
    replace(
    replace(
    replace(operations::TEXT,
        'site.addzero.biz.iot.inspection.generated.entity.IotPatrolPlan',
        'site.addzero.biz.iot.inspection.plan.generated.entity.IotPatrolPlan'),
        'site.addzero.biz.iot.inspection.generated.entity.IotPatrolPoint',
        'site.addzero.biz.iot.inspection.point.generated.entity.IotPatrolPoint'),
        'site.addzero.biz.iot.inspection.generated.entity.IotPatrolRoute',
        'site.addzero.biz.iot.inspection.route.generated.entity.IotPatrolRoute'),
        'site.addzero.biz.iot.inspection.generated.entity.IotPatrolTask',
        'site.addzero.biz.iot.inspection.task.generated.entity.IotPatrolTask'),
        'site.addzero.biz.iot.maintenance.generated.entity.IotMaintenanceTask',
        'site.addzero.biz.iot.maintenance.task.generated.entity.IotMaintenanceTask'),
        'site.addzero.biz.iot.repair.generated.entity.IotRepairTaskRecord',
        'site.addzero.biz.iot.repair.task.generated.entity.IotRepairTaskRecord'),
        'site.addzero.biz.iot.repair.generated.entity.IotRepairTask',
        'site.addzero.biz.iot.repair.task.generated.entity.IotRepairTask')::JSONB
WHERE operations::TEXT LIKE '%site.addzero.biz.iot.%';

UPDATE lowcode_model
SET entity_config = replace(
        replace(
            replace(entity_config::TEXT,
                'site.addzero.biz.iot.inspection.generated.entity.IotPatrolTask',
                'site.addzero.biz.iot.inspection.task.generated.entity.IotPatrolTask'),
            'site.addzero.biz.iot.maintenance.generated.entity.IotMaintenanceTask',
            'site.addzero.biz.iot.maintenance.task.generated.entity.IotMaintenanceTask'),
        'site.addzero.biz.iot.repair.generated.entity.IotRepairTaskRecord',
        'site.addzero.biz.iot.repair.task.generated.entity.IotRepairTaskRecord')::JSONB,
    route_config = CASE
        WHEN route_config IS NULL THEN NULL
        ELSE replace(
            replace(
            replace(
            replace(
            replace(
            replace(
            replace(route_config::TEXT,
                'site.addzero.biz.iot.inspection.generated.entity.IotPatrolPlan',
                'site.addzero.biz.iot.inspection.plan.generated.entity.IotPatrolPlan'),
                'site.addzero.biz.iot.inspection.generated.entity.IotPatrolPoint',
                'site.addzero.biz.iot.inspection.point.generated.entity.IotPatrolPoint'),
                'site.addzero.biz.iot.inspection.generated.entity.IotPatrolRoute',
                'site.addzero.biz.iot.inspection.route.generated.entity.IotPatrolRoute'),
                'site.addzero.biz.iot.inspection.generated.entity.IotPatrolTask',
                'site.addzero.biz.iot.inspection.task.generated.entity.IotPatrolTask'),
                'site.addzero.biz.iot.maintenance.generated.entity.IotMaintenanceTask',
                'site.addzero.biz.iot.maintenance.task.generated.entity.IotMaintenanceTask'),
                'site.addzero.biz.iot.repair.generated.entity.IotRepairTaskRecord',
                'site.addzero.biz.iot.repair.task.generated.entity.IotRepairTaskRecord'),
                'site.addzero.biz.iot.repair.generated.entity.IotRepairTask',
                'site.addzero.biz.iot.repair.task.generated.entity.IotRepairTask')::JSONB
    END
WHERE target_module = ':lib:biz:iot';

UPDATE lowcode_dto
SET fields = replace(
    replace(
    replace(fields::TEXT,
        'site.addzero.biz.iot.inspection.generated.entity.IotPatrolTask',
        'site.addzero.biz.iot.inspection.task.generated.entity.IotPatrolTask'),
        'site.addzero.biz.iot.maintenance.generated.entity.IotMaintenanceTask',
        'site.addzero.biz.iot.maintenance.task.generated.entity.IotMaintenanceTask'),
        'site.addzero.biz.iot.repair.generated.entity.IotRepairTask',
        'site.addzero.biz.iot.repair.task.generated.entity.IotRepairTask')::JSONB
WHERE target_module = ':lib:biz:iot';

UPDATE lowcode_route_binding
SET route_config = replace(
    replace(
    replace(
    replace(
    replace(
    replace(
    replace(route_config::TEXT,
        'site.addzero.biz.iot.inspection.generated.entity.IotPatrolPlan',
        'site.addzero.biz.iot.inspection.plan.generated.entity.IotPatrolPlan'),
        'site.addzero.biz.iot.inspection.generated.entity.IotPatrolPoint',
        'site.addzero.biz.iot.inspection.point.generated.entity.IotPatrolPoint'),
        'site.addzero.biz.iot.inspection.generated.entity.IotPatrolRoute',
        'site.addzero.biz.iot.inspection.route.generated.entity.IotPatrolRoute'),
        'site.addzero.biz.iot.inspection.generated.entity.IotPatrolTask',
        'site.addzero.biz.iot.inspection.task.generated.entity.IotPatrolTask'),
        'site.addzero.biz.iot.maintenance.generated.entity.IotMaintenanceTask',
        'site.addzero.biz.iot.maintenance.task.generated.entity.IotMaintenanceTask'),
        'site.addzero.biz.iot.repair.generated.entity.IotRepairTaskRecord',
        'site.addzero.biz.iot.repair.task.generated.entity.IotRepairTaskRecord'),
        'site.addzero.biz.iot.repair.generated.entity.IotRepairTask',
        'site.addzero.biz.iot.repair.task.generated.entity.IotRepairTask')::JSONB
WHERE target_module = ':lib:biz:iot';
