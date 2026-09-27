-- SCADA 画面、流程与运行页面由 full-stack-scada 功能包提供。
INSERT INTO "system_menu" (
    "create_time", "update_time", "id", "creator", "updater", "name", "permission", "type", "sort",
    "parent_id", "path", "icon", "component", "component_name", "status", "visible",
    "keep_alive", "always_show"
)
VALUES (
    CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 6300, 1, 1, '组态画面', '', 1, 20,
    0, 'scada', 'ep:monitor', NULL, NULL, 1, TRUE, TRUE, TRUE
)
ON CONFLICT ("id") DO UPDATE SET
    "name" = EXCLUDED."name",
    "type" = EXCLUDED."type",
    "sort" = EXCLUDED."sort",
    "path" = EXCLUDED."path",
    "icon" = EXCLUDED."icon",
    "component" = NULL,
    "component_name" = NULL,
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP;

WITH menu_seed(id, sort, path, name, component, component_name, permission) AS (
    VALUES
        (6310, 1, 'project', 'SCADA 项目', 'scada/project/index', 'ScadaProjectIndex', 'scada:project:query'),
        (6311, 2, 'screen', '组态画面', 'scada/screen/index', 'ScadaScreenIndex', 'scada:screen:query'),
        (6312, 3, 'flow', '流程编排', 'scada/flow/index', 'ScadaFlowIndex', 'scada:flow:query'),
        (6313, 4, 'runtime', '运行画面', 'scada/runtime/index', 'ScadaRuntimeIndex', 'scada:runtime:query'),
        (6314, 5, 'node-red', 'Node-RED', 'scada/node-red/index', 'ScadaNodeRedIndex', 'scada:nodered:query')
)
INSERT INTO "system_menu" (
    "create_time", "update_time", "id", "creator", "updater", "name", "permission", "type", "sort",
    "parent_id", "path", "icon", "component", "component_name", "status", "visible",
    "keep_alive", "always_show"
)
SELECT
    CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, seed.id, 1, 1, seed.name, seed.permission, 2, seed.sort,
    6300, seed.path, '', seed.component, seed.component_name, 1, TRUE, TRUE, TRUE
FROM menu_seed seed
ON CONFLICT ("id") DO UPDATE SET
    "name" = EXCLUDED."name",
    "sort" = EXCLUDED."sort",
    "parent_id" = EXCLUDED."parent_id",
    "path" = EXCLUDED."path",
    "component" = EXCLUDED."component",
    "component_name" = EXCLUDED."component_name",
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP;

INSERT INTO "role_menu_mapping" ("role_id", "menu_id")
SELECT role."id", menu."id"
FROM "system_role" role
CROSS JOIN "system_menu" menu
WHERE role."id" = 1
  AND menu."id" IN (6300, 6310, 6311, 6312, 6313, 6314)
ON CONFLICT DO NOTHING;
