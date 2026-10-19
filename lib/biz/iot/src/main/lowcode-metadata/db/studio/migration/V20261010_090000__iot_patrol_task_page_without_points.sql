-- 巡检任务分页（/iot/patrol-task page）在 fetch 多对多 patrolPoints 时，
-- Jimmer 生成的目标表加载 SQL 会引用未 JOIN 的中间表别名，导致列表 500：
--   missing FROM-clause entry for table "tb_3_"
-- 列表页不需要逐点明细（详情页由 /iot/patrol-task/detail 独立 fetcher 提供），
-- 因此从读取契约移除 patrolPoints.* 与 patrolPointIds，保留计划、路线、设备、项目等。
WITH patrol_fetch(model_code, paths) AS (
    VALUES (
        'iotPatrolTask',
        '["device.*", "deviceId", "patrolPlan.*", "patrolPlanId", "patrolRoute.*", "patrolRouteId", "project.*", "projectId"]'::JSONB
    )
)
UPDATE lowcode_model model
SET route_config = jsonb_set(COALESCE(model.route_config, '{}'::JSONB), '{fetchPaths}', patrol_fetch.paths, true),
    update_time = TIMESTAMP '2026-10-10 09:00:00',
    version = version + 1
FROM patrol_fetch
WHERE model.model_code = patrol_fetch.model_code;
