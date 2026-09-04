DELETE FROM "role_menu_mapping"
WHERE "menu_id" IN (
    SELECT "id"
    FROM "system_menu"
    WHERE "parent_id" IN (4002, 4008, 4014)
       OR "component" IN (
           'Equipment/product/component/details',
           'Equipment/equipmentPlus/details',
           'Equipment/equipmentClass/index'
       )
);

DELETE FROM "system_menu"
WHERE "parent_id" IN (4002, 4008, 4014)
   OR "component" IN (
       'Equipment/product/component/details',
       'Equipment/equipmentPlus/details',
       'Equipment/equipmentClass/index'
   );
