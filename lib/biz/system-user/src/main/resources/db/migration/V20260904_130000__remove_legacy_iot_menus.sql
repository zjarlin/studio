WITH canonical AS (
    SELECT
        COALESCE(
            (SELECT "id" FROM "system_menu"
             WHERE "component" = 'generated/IotProduct/index'
               AND "path" = 'product/index'
             ORDER BY "id" LIMIT 1),
            (SELECT "id" FROM "system_menu" WHERE "id" = 4002)
        ) AS product_id,
        COALESCE(
            (SELECT "id" FROM "system_menu"
             WHERE "component" = 'generated/IotDevice/index'
               AND "path" = 'equipmentPlus/index'
             ORDER BY "id" LIMIT 1),
            (SELECT "id" FROM "system_menu" WHERE "id" = 4008)
        ) AS device_id
), moved_permissions AS (
    UPDATE "system_menu" permission
    SET "parent_id" = CASE
        WHEN permission."parent_id" = 4002 THEN canonical.product_id
        WHEN permission."parent_id" = 4008 THEN canonical.device_id
        WHEN permission."parent_id" = 4014 THEN canonical.product_id
    END,
        "update_time" = TIMESTAMP '2026-09-04 13:00:00'
    FROM canonical
    WHERE permission."type" = 3
      AND permission."parent_id" IN (4002, 4008, 4014)
      AND CASE
          WHEN permission."parent_id" = 4002 THEN canonical.product_id
          WHEN permission."parent_id" = 4008 THEN canonical.device_id
          WHEN permission."parent_id" = 4014 THEN canonical.product_id
      END IS NOT NULL
    RETURNING permission."id"
)
SELECT COUNT(*) FROM moved_permissions;

WITH canonical AS (
    SELECT
        COALESCE(
            (SELECT "id" FROM "system_menu"
             WHERE "component" = 'generated/IotProduct/index'
               AND "path" = 'product/index'
             ORDER BY "id" LIMIT 1),
            (SELECT "id" FROM "system_menu" WHERE "id" = 4002)
        ) AS product_id,
        COALESCE(
            (SELECT "id" FROM "system_menu"
             WHERE "component" = 'generated/IotDevice/index'
               AND "path" = 'equipmentPlus/index'
             ORDER BY "id" LIMIT 1),
            (SELECT "id" FROM "system_menu" WHERE "id" = 4008)
        ) AS device_id
), replacement_mappings AS (
    INSERT INTO "role_menu_mapping" ("role_id", "menu_id")
    SELECT mapping."role_id",
           CASE
               WHEN mapping."menu_id" = 4002 THEN canonical.product_id
               WHEN mapping."menu_id" = 4008 THEN canonical.device_id
               WHEN mapping."menu_id" = 4014 THEN canonical.product_id
           END
    FROM "role_menu_mapping" mapping
    CROSS JOIN canonical
    WHERE mapping."menu_id" IN (4002, 4008, 4014)
      AND CASE
          WHEN mapping."menu_id" = 4002 THEN canonical.product_id
          WHEN mapping."menu_id" = 4008 THEN canonical.device_id
          WHEN mapping."menu_id" = 4014 THEN canonical.product_id
      END IS NOT NULL
      AND CASE
          WHEN mapping."menu_id" = 4002 THEN canonical.product_id
          WHEN mapping."menu_id" = 4008 THEN canonical.device_id
          WHEN mapping."menu_id" = 4014 THEN canonical.product_id
      END <> mapping."menu_id"
    ON CONFLICT DO NOTHING
    RETURNING "menu_id"
)
SELECT COUNT(*) FROM replacement_mappings;

DELETE FROM "role_menu_mapping" mapping
WHERE mapping."menu_id" IN (4002, 4008)
  AND EXISTS (
      SELECT 1
      FROM "system_menu" replacement
      WHERE replacement."component" = CASE mapping."menu_id"
          WHEN 4002 THEN 'generated/IotProduct/index'
          WHEN 4008 THEN 'generated/IotDevice/index'
      END
        AND replacement."id" <> mapping."menu_id"
        AND (
            (mapping."menu_id" = 4002 AND replacement."path" = 'product/index')
            OR (mapping."menu_id" = 4008 AND replacement."path" = 'equipmentPlus/index')
        )
  );

DELETE FROM "system_menu" menu
WHERE menu."id" IN (4002, 4008)
  AND EXISTS (
      SELECT 1
      FROM "system_menu" replacement
      WHERE replacement."component" = CASE menu."id"
          WHEN 4002 THEN 'generated/IotProduct/index'
          WHEN 4008 THEN 'generated/IotDevice/index'
      END
        AND replacement."id" <> menu."id"
        AND (
            (menu."id" = 4002 AND replacement."path" = 'product/index')
            OR (menu."id" = 4008 AND replacement."path" = 'equipmentPlus/index')
        )
  );

DELETE FROM "role_menu_mapping"
WHERE "menu_id" = 4014;

DELETE FROM "system_menu"
WHERE "id" = 4014;

DELETE FROM "role_menu_mapping" mapping
WHERE mapping."menu_id" IN (
    SELECT menu."id"
    FROM "system_menu" menu
    WHERE menu."component" IN (
        'Equipment/product/component/details',
        'Equipment/equipmentPlus/details',
        'Equipment/equipmentClass/index'
    )
       OR (
           menu."component" = 'generated/IotProductCategory/index'
           AND menu."path" = 'productClass/index'
       )
);

DELETE FROM "system_menu" menu
WHERE menu."component" IN (
    'Equipment/product/component/details',
    'Equipment/equipmentPlus/details',
    'Equipment/equipmentClass/index'
)
   OR (
       menu."component" = 'generated/IotProductCategory/index'
       AND menu."path" = 'productClass/index'
   );
