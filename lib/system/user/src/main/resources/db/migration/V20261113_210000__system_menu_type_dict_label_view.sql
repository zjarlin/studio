-- 「菜单管理」改名为「视图管理」后，视图类型字典也要跟着泛化：
-- 菜单只是视图在侧栏上的投影，详情页、按钮同样是视图。
-- 只改展示标签，不改 value（1/2/3）——后端 type 语义与角色授权数据都按 value 存。
UPDATE "system_dict_type"
SET "name" = '视图类型',
    "remark" = '目录、页面和按钮的类型（统称视图）。',
    "update_time" = CURRENT_TIMESTAMP
WHERE "type" = 'system_menu_type';

UPDATE "system_dict_data"
SET "label" = '页面',
    "update_time" = CURRENT_TIMESTAMP
WHERE "dict_type" = 'system_menu_type'
  AND "value" = '2';
