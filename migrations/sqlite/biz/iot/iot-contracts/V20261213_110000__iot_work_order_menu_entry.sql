-- 待办工单：告警中心下的新入口（对应页面 iot/alert/work-order/index）。
-- PG 孪生：父级「告警中心」不存在则跳过；已有同 component 入口只做对齐，不重复插入。
-- SQLite 菜单表 id 非自增，常规数字段取下一个空位；布尔用 1/0。

INSERT INTO "system_menu" (
    "create_time", "update_time", "creator", "updater", "id", "name", "permission", "type", "sort",
    "parent_id", "path", "icon", "component", "component_name", "status", "visible",
    "keep_alive", "always_show"
)
SELECT CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 1, 1,
       COALESCE((SELECT MAX("id") FROM "system_menu" WHERE "id" < 1000000000000), 5000) + 1,
       '待办工单', '', 2, 5, alert_root_id, 'work-order', 'fa-solid:list-check',
       'iot/alert/work-order/index', 'IotWorkOrder', 1, 1, 1, 1
FROM (
    SELECT "id" AS alert_root_id
    FROM "system_menu"
    WHERE "type" = 1 AND BTRIM("path", '/') = 'alert'
    ORDER BY "id" LIMIT 1
) AS alert_root
WHERE alert_root_id IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM "system_menu" WHERE "component" = 'iot/alert/work-order/index'
  );

UPDATE "system_menu"
SET "name" = '待办工单',
    "component" = 'iot/alert/work-order/index',
    "component_name" = 'IotWorkOrder',
    "path" = 'work-order',
    "status" = 1,
    "visible" = 1,
    "update_time" = CURRENT_TIMESTAMP
WHERE "type" = 2
  AND "component" = 'iot/alert/work-order/index'
  AND (
      "component_name" <> 'IotWorkOrder'
      OR "name" <> '待办工单'
      OR "status" <> 1
      OR "visible" IS NOT 1
  );
