-- 恢复宿主仍保留但未随初始化数据写入的巡检菜单，并修复规则、告警菜单的状态、
-- 页面路径、REST 权限和角色授权。脚本可重复执行，不覆盖已有页面的其他配置。

WITH inspection_menu(id, name, sort, path, component, component_name) AS (
    VALUES
        (3000000000000006076::bigint, '巡检管理', 5, 'inspection', NULL::varchar, NULL::varchar),
        (3000000000000006077::bigint, '巡检点', 1, 'dot', 'Inspection/dot/index', 'InspectionDot'),
        (3000000000000006078::bigint, '巡检路线', 2, 'line', 'Inspection/line/index', 'InspectionLine'),
        (3000000000000006079::bigint, '巡检计划', 3, 'plan', 'Inspection/plan/index', 'InspectionPlan'),
        (3000000000000006080::bigint, '巡检任务', 4, 'task', 'Inspection/task/index', 'InspectionTask')
)
INSERT INTO "system_menu" (
    "create_time", "update_time", "id", "creator", "updater", "name", "permission", "type", "sort",
    "parent_id", "path", "icon", "component", "component_name", "status", "visible",
    "keep_alive", "always_show"
)
SELECT
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP,
    menu.id,
    1,
    1,
    menu.name,
    '',
    CASE WHEN menu.component IS NULL THEN 1 ELSE 2 END,
    menu.sort,
    CASE WHEN menu.id = 3000000000000006076 THEN 4000 ELSE 3000000000000006076 END,
    menu.path,
    CASE
        WHEN menu.id = 3000000000000006076 THEN 'ep:location'
        WHEN menu.id = 3000000000000006077 THEN 'ep:place'
        WHEN menu.id = 3000000000000006078 THEN 'ep:guide'
        WHEN menu.id = 3000000000000006079 THEN 'ep:calendar'
        ELSE 'ep:list'
    END,
    menu.component,
    menu.component_name,
    1,
    TRUE,
    FALSE,
    TRUE
FROM inspection_menu menu
ON CONFLICT ("id") DO UPDATE SET
    "name" = EXCLUDED."name",
    "type" = EXCLUDED."type",
    "sort" = EXCLUDED."sort",
    "parent_id" = EXCLUDED."parent_id",
    "path" = EXCLUDED."path",
    "icon" = EXCLUDED."icon",
    "component" = EXCLUDED."component",
    "component_name" = EXCLUDED."component_name",
    "status" = 1,
    "visible" = TRUE,
    "keep_alive" = EXCLUDED."keep_alive",
    "always_show" = EXCLUDED."always_show",
    "update_time" = CURRENT_TIMESTAMP;

WITH inspection_permission(id, name, permission, sort, parent_id) AS (
    VALUES
        (3000000000000006090::bigint, '巡检点查询', 'GET:/iot/patrol-point/**', 1, 3000000000000006077::bigint),
        (3000000000000006091::bigint, '巡检点创建', 'POST:/iot/patrol-point/**', 2, 3000000000000006077::bigint),
        (3000000000000006092::bigint, '巡检点更新', 'PUT:/iot/patrol-point/**', 3, 3000000000000006077::bigint),
        (3000000000000006093::bigint, '巡检点删除', 'DELETE:/iot/patrol-point/**', 4, 3000000000000006077::bigint),
        (3000000000000006094::bigint, '巡检路线查询', 'GET:/iot/patrol-route/**', 1, 3000000000000006078::bigint),
        (3000000000000006095::bigint, '巡检路线创建', 'POST:/iot/patrol-route/**', 2, 3000000000000006078::bigint),
        (3000000000000006096::bigint, '巡检路线更新', 'PUT:/iot/patrol-route/**', 3, 3000000000000006078::bigint),
        (3000000000000006097::bigint, '巡检路线删除', 'DELETE:/iot/patrol-route/**', 4, 3000000000000006078::bigint),
        (3000000000000006098::bigint, '巡检计划查询', 'GET:/iot/patrol-plan/**', 1, 3000000000000006079::bigint),
        (3000000000000006099::bigint, '巡检计划创建', 'POST:/iot/patrol-plan/**', 2, 3000000000000006079::bigint),
        (3000000000000006100::bigint, '巡检计划更新', 'PUT:/iot/patrol-plan/**', 3, 3000000000000006079::bigint),
        (3000000000000006101::bigint, '巡检计划删除', 'DELETE:/iot/patrol-plan/**', 4, 3000000000000006079::bigint),
        (3000000000000006102::bigint, '巡检任务查询', 'GET:/iot/patrol-task/**', 1, 3000000000000006080::bigint),
        (3000000000000006103::bigint, '巡检任务创建', 'POST:/iot/patrol-task/**', 2, 3000000000000006080::bigint),
        (3000000000000006104::bigint, '巡检任务更新', 'PUT:/iot/patrol-task/**', 3, 3000000000000006080::bigint),
        (3000000000000006105::bigint, '巡检任务删除', 'DELETE:/iot/patrol-task/**', 4, 3000000000000006080::bigint)
)
INSERT INTO "system_menu" (
    "create_time", "update_time", "id", "creator", "updater", "name", "permission", "type", "sort",
    "parent_id", "path", "icon", "component", "component_name", "status", "visible",
    "keep_alive", "always_show"
)
SELECT
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP,
    permission.id,
    1,
    1,
    permission.name,
    permission.permission,
    3,
    permission.sort,
    permission.parent_id,
    '',
    '',
    '',
    '',
    1,
    TRUE,
    FALSE,
    TRUE
FROM inspection_permission permission
ON CONFLICT ("id") DO UPDATE SET
    "name" = EXCLUDED."name",
    "permission" = EXCLUDED."permission",
    "type" = EXCLUDED."type",
    "sort" = EXCLUDED."sort",
    "parent_id" = EXCLUDED."parent_id",
    "path" = EXCLUDED."path",
    "icon" = EXCLUDED."icon",
    "component" = EXCLUDED."component",
    "component_name" = EXCLUDED."component_name",
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP;

UPDATE "system_menu"
SET "name" = '规则管理',
    "sort" = 3,
    "parent_id" = 4000,
    "path" = 'rule',
    "icon" = 'fa-solid:cogs',
    "component" = NULL,
    "component_name" = NULL,
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 4048;

UPDATE "system_menu"
SET "name" = '场景联动',
    "parent_id" = 4048,
    "path" = 'scene',
    "icon" = 'ep:link',
    "component" = 'iot/rule/scene/index',
    "component_name" = 'IoTSceneRule',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 4049;

UPDATE "system_menu"
SET "permission" = 'GET:/iot/scene-rule/**',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 5013;

UPDATE "system_menu"
SET "permission" = 'POST:/iot/scene-rule/**',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 5014;

UPDATE "system_menu"
SET "permission" = 'PUT:/iot/scene-rule/**',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 5015;

UPDATE "system_menu"
SET "permission" = 'DELETE:/iot/scene-rule/**',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 5016;

UPDATE "system_menu"
SET "name" = '数据流转',
    "parent_id" = 4048,
    "path" = 'data-rule',
    "icon" = 'ep:guide',
    "component" = 'iot/rule/databridge/index',
    "component_name" = 'IoTDataBridge',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 4051;

UPDATE "system_menu"
SET "permission" = 'GET:/iot/data-bridge/**',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 4052;

UPDATE "system_menu"
SET "permission" = 'POST:/iot/data-bridge/**',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 4053;

UPDATE "system_menu"
SET "permission" = 'PUT:/iot/data-bridge/**',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 4054;

UPDATE "system_menu"
SET "permission" = 'DELETE:/iot/data-bridge/**',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 4055;

UPDATE "system_menu"
SET "permission" = 'GET:/iot/data-bridge/**',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 5018;

UPDATE "system_menu"
SET "permission" = 'POST:/iot/data-bridge/**',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 5019;

UPDATE "system_menu"
SET "permission" = 'PUT:/iot/data-bridge/**',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 5020;

UPDATE "system_menu"
SET "permission" = 'DELETE:/iot/data-bridge/**',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 5021;

UPDATE "system_menu"
SET "name" = '告警中心',
    "sort" = 4,
    "parent_id" = 4000,
    "path" = 'alert',
    "icon" = 'fa:soundcloud',
    "component" = NULL,
    "component_name" = NULL,
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 5028;

UPDATE "system_menu"
SET "name" = '告警配置',
    "parent_id" = 5028,
    "path" = 'config',
    "icon" = 'fa:connectdevelop',
    "component" = 'iot/alert/config/index',
    "component_name" = 'IotAlertConfig',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 5022;

UPDATE "system_menu"
SET "permission" = 'GET:/iot/alert-config/**',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 5023;

UPDATE "system_menu"
SET "permission" = 'POST:/iot/alert-config/**',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 5024;

UPDATE "system_menu"
SET "permission" = 'PUT:/iot/alert-config/**',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 5025;

UPDATE "system_menu"
SET "permission" = 'DELETE:/iot/alert-config/**',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 5026;

UPDATE "system_menu"
SET "name" = '告警记录',
    "parent_id" = 5028,
    "path" = 'record',
    "icon" = 'fa-solid:record-vinyl',
    "component" = 'iot/alert/record/index',
    "component_name" = 'IotAlertRecord',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 5029;

UPDATE "system_menu"
SET "permission" = 'GET:/iot/fault-alarm/**',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 5030;

UPDATE "system_menu"
SET "permission" = 'POST:/iot/fault-alarm/**',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" = 5031;

UPDATE "system_menu"
SET "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" IN (
    3000000000000006076,
    3000000000000006077,
    3000000000000006078,
    3000000000000006079,
    3000000000000006080,
    4048,
    4049,
    4051,
    5028,
    5022,
    5029
);

WITH RECURSIVE menu_tree AS (
    SELECT
        menu."id",
        menu."parent_id"
    FROM "system_menu" menu
    WHERE menu."id" IN (
        3000000000000006076,
        4048,
        5028
    )

    UNION

    SELECT
        child."id",
        child."parent_id"
    FROM "system_menu" child
    INNER JOIN menu_tree parent ON parent."id" = child."parent_id"
), authorized_menu AS (
    SELECT menu."id"
    FROM menu_tree menu
    UNION
    SELECT menu."id"
    FROM "system_menu" menu
    WHERE menu."id" IN (
        3000000000000006077,
        3000000000000006078,
        3000000000000006079,
        3000000000000006080,
        4049,
        4051,
        5022,
        5029
    )
)
INSERT INTO "role_menu_mapping" ("role_id", "menu_id")
SELECT role."id", menu."id"
FROM "system_role" role
CROSS JOIN authorized_menu menu
WHERE role."id" IN (1, 155)
ON CONFLICT DO NOTHING;
