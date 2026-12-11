-- 待办工单：告警中心下的新入口（对应页面 iot/alert/work-order/index）。
--
-- 背景：规则「创建工单」动作落地为轻量待办工单（OPEN 待办池 + 人工认领/处理/关闭），
-- 本迁移把页面挂进告警中心。口径与通知策略入口一致：
--   * 只改自己这一条入口；父级「告警中心」不存在时整段跳过，不对空库凭空造导航；
--   * 幂等：已有同 component 的入口只做对齐（改名/改路径/启用），不新增重复行；
--   * 不覆盖宿主自己维护的图标/权限/缓存策略。

DO $iot_work_order_menu$
DECLARE
    alert_root_id BIGINT;
    order_id BIGINT;
BEGIN
    SELECT "id" INTO alert_root_id
    FROM "system_menu"
    WHERE "type" = 1
      AND BTRIM("path", '/') = 'alert'
    ORDER BY "id"
    LIMIT 1;

    IF alert_root_id IS NULL THEN
        RETURN;
    END IF;

    SELECT "id" INTO order_id
    FROM "system_menu"
    WHERE "type" = 2
      AND "component" = 'iot/alert/work-order/index'
    ORDER BY "id"
    LIMIT 1;

    IF order_id IS NULL THEN
        -- 菜单表 id 不是自增列：在常规数字段内取下一个空位（雪花号段不受影响）。
        SELECT COALESCE(MAX("id"), 5000) + 1 INTO order_id
        FROM "system_menu"
        WHERE "id" < 1000000000000;

        INSERT INTO "system_menu" (
            "create_time", "update_time", "creator", "updater", "id", "name", "permission", "type", "sort",
            "parent_id", "path", "icon", "component", "component_name", "status", "visible",
            "keep_alive", "always_show"
        ) VALUES (
            CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 1, 1, order_id, '待办工单', '', 2, 5,
            alert_root_id, 'work-order', 'fa-solid:list-check', 'iot/alert/work-order/index',
            'IotWorkOrder', 1, TRUE, TRUE, TRUE
        );
    ELSE
        UPDATE "system_menu"
        SET "name" = '待办工单',
            "component" = 'iot/alert/work-order/index',
            "component_name" = 'IotWorkOrder',
            "path" = 'work-order',
            "status" = 1,
            "visible" = TRUE,
            "update_time" = CURRENT_TIMESTAMP
        WHERE "id" = order_id
          AND (
              "component" <> 'iot/alert/work-order/index'
              OR "component_name" <> 'IotWorkOrder'
              OR "name" <> '待办工单'
              OR "status" <> 1
              OR "visible" IS NOT TRUE
          );
    END IF;
END;
$iot_work_order_menu$;
