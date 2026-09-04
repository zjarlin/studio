DELETE FROM "role_menu_mapping" mapping
WHERE mapping."menu_id" IN (
    SELECT menu."id"
    FROM "system_menu" menu
    WHERE menu."id" IN (4002, 4008, 4014)
       OR menu."component" IN (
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
WHERE menu."id" IN (4002, 4008, 4014)
   OR menu."component" IN (
       'Equipment/product/component/details',
       'Equipment/equipmentPlus/details',
       'Equipment/equipmentClass/index'
   )
   OR (
       menu."component" = 'generated/IotProductCategory/index'
       AND menu."path" = 'productClass/index'
   );
