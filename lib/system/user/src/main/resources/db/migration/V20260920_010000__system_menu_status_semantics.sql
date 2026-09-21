-- 历史启用状态迁移遗漏了菜单：旧语义为 0 启用、1 停用，现有运行时统一使用 1 启用。
-- 仅转换原迁移成功执行前创建且未再编辑的菜单，保留此后按新语义维护的状态。
WITH legacy_status_boundary AS (
    SELECT MIN("installed_on") AS "switched_at"
    FROM "flyway_schema_history"
    WHERE "version" = '20260818.005000'
      AND "script" = 'V20260818_005000__system_identity_status_semantics.sql'
      AND "success" = TRUE
)
UPDATE "system_menu" AS menu
SET "status" = 1 - menu."status"
FROM legacy_status_boundary AS boundary
WHERE menu."status" IN (0, 1)
  AND menu."create_time" <= boundary."switched_at"
  AND COALESCE(menu."update_time", menu."create_time") <= boundary."switched_at";
