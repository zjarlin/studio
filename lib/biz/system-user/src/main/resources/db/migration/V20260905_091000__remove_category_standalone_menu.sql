UPDATE "system_menu"
SET "parent_id" = 3000000000000005020,
    "update_time" = TIMESTAMP '2026-09-05 09:10:00'
WHERE "type" = 3
  AND "permission" LIKE 'iot:product-category:%';

DELETE FROM "role_menu_mapping" mapping
WHERE mapping."menu_id" IN (
    SELECT menu."id"
    FROM "system_menu" menu
    WHERE menu."type" = 2
      AND menu."component" = 'generated/IotProductCategory/index'
);

DELETE FROM "system_menu"
WHERE "type" = 2
  AND "component" = 'generated/IotProductCategory/index';
