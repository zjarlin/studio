-- 隐藏「告警接收人」旧入口（仅隐藏，保留页面代码与数据表，可随时恢复）。
-- 与 PG V20261119_200000 对齐；SQLite baseline 的 metadata 列是 TEXT，用 json_set 合并。
-- 幂等：只更新仍为显示态或覆盖值未写死的记录。

UPDATE "system_menu"
SET "status" = 0,
    "visible" = 0,
    "update_time" = CURRENT_TIMESTAMP
WHERE "type" = 2
  AND "component" = 'iot/alert/recipient/index'
  AND ("status" <> 0 OR "visible" IS NOT 0);

UPDATE "system_menu_metadata"
SET "overrides" = json_set(
        json_set(COALESCE("overrides", '{}'), '$.status', '0'),
        '$.visible', 'false'),
    "applied" = json_set(
        json_set(COALESCE("applied", '{}'), '$.status', '0'),
        '$.visible', 'false')
WHERE "menu_id" IN (
    SELECT "id" FROM "system_menu"
    WHERE "type" = 2 AND "component" = 'iot/alert/recipient/index'
)
  AND "id" NOT LIKE '%#btn-%'
  AND (
    COALESCE(json_extract("overrides", '$.status'), '') <> '0'
    OR COALESCE(json_extract("overrides", '$.visible'), '') <> 'false'
    OR COALESCE(json_extract("applied", '$.status'), '') <> '0'
    OR COALESCE(json_extract("applied", '$.visible'), '') <> 'false'
  );
