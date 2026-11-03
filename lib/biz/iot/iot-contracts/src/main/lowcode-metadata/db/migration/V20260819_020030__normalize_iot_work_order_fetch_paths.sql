-- 为子类型直接加载根表设备，并消除历史迁移追加产生的重复路径。
WITH fetch_paths(model_code, paths) AS (
    VALUES
        (
            'iotMaintenanceTask',
            '["completedBy.*", "completedById", "device.*", "deviceId", "maintenancePlan.*", "maintenancePlan.device.*", "maintenancePlanId", "startedBy.*", "startedById", "taskStatus"]'::JSONB
        ),
        (
            'iotMalfunction',
            '["device.*", "deviceId", "reportUser.*", "taskStatus"]'::JSONB
        ),
        (
            'iotPatrolTask',
            '["device.*", "deviceId", "patrolPlan.*", "patrolPlanId", "patrolPointIds", "patrolPoints.*", "patrolRoute.*", "patrolRouteId", "project.*", "projectId", "status", "taskNo"]'::JSONB
        ),
        (
            'iotRepairTask',
            '["device.*", "deviceId", "malfunction.*", "malfunction.device.*", "malfunction.reportUser.*", "malfunctionId", "taskStatus"]'::JSONB
        )
)
UPDATE lowcode_model model
SET route_config = jsonb_set(COALESCE(model.route_config, '{}'::JSONB), '{fetchPaths}', fetch_paths.paths, true),
    update_time = TIMESTAMP '2026-08-19 02:03:00'
FROM fetch_paths
WHERE model.model_code = fetch_paths.model_code;
