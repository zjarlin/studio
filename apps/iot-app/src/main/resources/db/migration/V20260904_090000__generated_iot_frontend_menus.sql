UPDATE "system_menu"
SET "component" = 'generated/IotProduct/index',
    "component_name" = 'IotProductGenerated',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = TIMESTAMP '2026-09-04 09:00:00'
WHERE "type" = 2
  AND (
      "component" IN ('Equipment/product/listIndex', 'iot/product/product/index')
      OR ("name" = '产品列表' AND "path" IN ('product', 'product/index'))
  );

UPDATE "system_menu"
SET "component" = 'generated/IotDevice/index',
    "component_name" = 'IotDeviceGenerated',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = TIMESTAMP '2026-09-04 09:00:00'
WHERE "type" = 2
  AND (
      "component" = 'Equipment/equipmentPlus/index'
      OR "component" = 'iot/device/device/index'
      OR ("name" = '设备列表' AND "path" IN ('device', 'equipmentPlus/index'))
  );

WITH menu_seed(id, name, sort, path, icon, component, component_name) AS (
    VALUES
        (3000000000000006001::bigint, '产品列表', 1, 'product/index', 'fa-solid:dice-d6', 'generated/IotProduct/index', 'IotProductGenerated'),
        (3000000000000006002::bigint, '设备列表', 3, 'equipmentPlus/index', 'fa-solid:layer-group', 'generated/IotDevice/index', 'IotDeviceGenerated')
), parent_menu AS (
    SELECT COALESCE(
        (SELECT "id" FROM "system_menu" WHERE "path" = '/Equipment' AND "type" = 1 ORDER BY "id" LIMIT 1),
        (SELECT "id" FROM "system_menu" WHERE "id" = 4001),
        0
    ) AS id
)
INSERT INTO "system_menu" (
    "create_time", "update_time", "id", "creator", "updater", "name", "permission", "type", "sort", "parent_id",
    "path", "icon", "component", "component_name", "status", "visible", "keep_alive", "always_show"
)
SELECT
    TIMESTAMP '2026-09-04 09:00:00',
    TIMESTAMP '2026-09-04 09:00:00',
    menu.id,
    1,
    1,
    menu.name,
    '',
    2,
    menu.sort,
    parent.id,
    menu.path,
    menu.icon,
    menu.component,
    menu.component_name,
    1,
    TRUE,
    FALSE,
    TRUE
FROM menu_seed menu
CROSS JOIN parent_menu parent
WHERE parent.id <> 0
  AND NOT EXISTS (
      SELECT 1
      FROM "system_menu" existing
      WHERE existing."component" = menu.component
  )
ON CONFLICT DO NOTHING;

INSERT INTO "role_menu_mapping" ("role_id", "menu_id")
SELECT role."id", menu."id"
FROM "system_role" role
CROSS JOIN "system_menu" menu
WHERE role."id" IN (1, 155)
  AND menu."component" IN ('generated/IotProduct/index', 'generated/IotDevice/index')
ON CONFLICT DO NOTHING;
