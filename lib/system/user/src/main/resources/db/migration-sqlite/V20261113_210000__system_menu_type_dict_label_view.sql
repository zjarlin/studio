-- 与 PG 迁移同义：视图类型字典的展示文案泛化，value（1/2/3）不动。
-- SQLite 侧字典数据可能尚未落库，本迁移对空表是空操作。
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
