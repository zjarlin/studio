WITH parent_menu AS (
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
    TIMESTAMP '2026-09-04 14:10:00',
    TIMESTAMP '2026-09-04 14:10:00',
    3000000000000005037::bigint,
    1,
    1,
    '产品分类',
    '',
    2,
    2,
    parent.id,
    'productClass/index',
    'ep:notebook',
    'generated/IotProductCategory/index',
    'IotProductCategoryGenerated',
    1,
    TRUE,
    FALSE,
    TRUE
FROM parent_menu parent
WHERE parent.id <> 0
ON CONFLICT ("id") DO UPDATE SET
    "update_time" = EXCLUDED."update_time",
    "name" = EXCLUDED."name",
    "sort" = EXCLUDED."sort",
    "parent_id" = EXCLUDED."parent_id",
    "path" = EXCLUDED."path",
    "icon" = EXCLUDED."icon",
    "component" = EXCLUDED."component",
    "component_name" = EXCLUDED."component_name",
    "status" = 1,
    "visible" = TRUE,
    "keep_alive" = FALSE,
    "always_show" = TRUE;

UPDATE "system_menu"
SET "status" = 0,
    "visible" = FALSE,
    "update_time" = TIMESTAMP '2026-09-04 14:10:00'
WHERE "component" = 'generated/IotProductCategory/index'
  AND "id" <> 3000000000000005037;

UPDATE "system_menu"
SET "parent_id" = 3000000000000005037,
    "update_time" = TIMESTAMP '2026-09-04 14:10:00'
WHERE "type" = 3
  AND "permission" LIKE 'iot:product-category:%';

INSERT INTO "system_menu" (
    "create_time", "update_time", "id", "creator", "updater", "name", "permission", "type", "sort", "parent_id",
    "path", "icon", "component", "component_name", "status", "visible", "keep_alive", "always_show"
)
VALUES
    (TIMESTAMP '2026-09-04 14:10:00', TIMESTAMP '2026-09-04 14:10:00', 4036, 1, 1, '设备导入', 'iot:device:import', 3, 6, 3000000000000005023, '', '', '', '', 1, TRUE, TRUE, TRUE),
    (TIMESTAMP '2026-09-04 14:10:00', TIMESTAMP '2026-09-04 14:10:00', 4043, 1, 1, '设备消息发送', 'iot:device:message-send', 3, 12, 3000000000000005023, '', '', '', '', 1, TRUE, TRUE, TRUE),
    (TIMESTAMP '2026-09-04 14:10:00', TIMESTAMP '2026-09-04 14:10:00', 4044, 1, 1, '设备属性查询', 'iot:device:property-query', 3, 10, 3000000000000005023, '', '', '', '', 1, TRUE, TRUE, TRUE),
    (TIMESTAMP '2026-09-04 14:10:00', TIMESTAMP '2026-09-04 14:10:00', 4045, 1, 1, '设备消息查询', 'iot:device:message-query', 3, 11, 3000000000000005023, '', '', '', '', 1, TRUE, TRUE, TRUE)
ON CONFLICT ("id") DO UPDATE SET
    "update_time" = EXCLUDED."update_time",
    "name" = EXCLUDED."name",
    "permission" = EXCLUDED."permission",
    "sort" = EXCLUDED."sort",
    "parent_id" = EXCLUDED."parent_id",
    "status" = 1,
    "visible" = TRUE;

INSERT INTO "role_menu_mapping" ("role_id", "menu_id")
SELECT role."id", menu."id"
FROM "system_role" role
CROSS JOIN "system_menu" menu
WHERE role."id" IN (1, 155)
  AND (
      menu."id" IN (
          3000000000000005020,
          3000000000000005023,
          3000000000000005037,
          4036,
          4043,
          4044,
          4045
      )
      OR menu."parent_id" IN (
          3000000000000005020,
          3000000000000005023,
          3000000000000005037
      )
  )
ON CONFLICT DO NOTHING;
