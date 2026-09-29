WITH menu_component(id, component) AS (
    VALUES
        (2092081991029039104::bigint, 'Fault/faultList/index'),
        (2092434590666027008::bigint, 'Fault/faultList/detail'),
        (3000000000000006074::bigint, 'Repair/assign/index'),
        (3000000000000006075::bigint, 'Repair/assign/detail'),
        (2091050699888586752::bigint, 'Repair/repair-task/index'),
        (2091050803445952512::bigint, 'Repair/repair-task/detail'),
        (2091767805011517440::bigint, 'Maintenance/planList/index'),
        (2092058353726857216::bigint, 'Maintenance/taskList/index'),
        (2092078126015651840::bigint, 'Maintenance/taskList/detail'),
        (3000000000000006077::bigint, 'Inspection/dot/index'),
        (3000000000000006078::bigint, 'Inspection/line/index'),
        (3000000000000006079::bigint, 'Inspection/plan/index'),
        (3000000000000006080::bigint, 'Inspection/task/index'),
        (2090633096527409152::bigint, 'Inspection/task/detail')
)
UPDATE "system_menu" AS menu
SET "component" = mapping.component,
    "update_time" = CURRENT_TIMESTAMP
FROM menu_component AS mapping
WHERE menu."id" = mapping.id
  AND COALESCE(BTRIM(menu."component"), '') = '';
