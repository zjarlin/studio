UPDATE "system_menu"
SET "component" = 'generated/IotProductCategory/index',
    "component_name" = 'IotProductCategoryGenerated',
    "status" = 1,
    "visible" = TRUE,
    "update_time" = TIMESTAMP '2026-09-04 10:01:00'
WHERE "type" = 2
  AND (
      "component" IN ('iot/product/category/index', 'Equipment/productClass/index')
      OR ("name" = '产品分类' AND "path" IN ('product/category', 'product-category'))
  );

INSERT INTO "system_menu" (
    "create_time", "update_time", "id", "creator", "updater", "name", "permission", "type", "sort", "parent_id",
    "path", "icon", "component", "component_name", "status", "visible", "keep_alive", "always_show"
)
SELECT
    TIMESTAMP '2026-09-04 10:01:00',
    TIMESTAMP '2026-09-04 10:01:00',
    3000000000000006003::bigint,
    1,
    1,
    '产品分类',
    '',
    2,
    2,
    parent.id,
    'product/category',
    'ep:notebook',
    'generated/IotProductCategory/index',
    'IotProductCategoryGenerated',
    1,
    TRUE,
    FALSE,
    TRUE
FROM (
    SELECT COALESCE(
        (SELECT "id" FROM "system_menu" WHERE "path" = '/Equipment' AND "type" = 1 ORDER BY "id" LIMIT 1),
        (SELECT "id" FROM "system_menu" WHERE "id" = 4001),
        0
    ) AS id
) parent
WHERE parent.id <> 0
  AND NOT EXISTS (
      SELECT 1 FROM "system_menu" existing
      WHERE existing."component" = 'generated/IotProductCategory/index'
  )
ON CONFLICT DO NOTHING;

INSERT INTO "role_menu_mapping" ("role_id", "menu_id")
SELECT role."id", menu."id"
FROM "system_role" role
CROSS JOIN "system_menu" menu
WHERE role."id" IN (1, 155)
  AND menu."component" = 'generated/IotProductCategory/index'
ON CONFLICT DO NOTHING;
