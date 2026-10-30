-- 告警接收人：IoT 域的共享能力（告警配置、告警记录、规则联动都引用同一张接收人表）。
--
-- 背景：接收人页面原先只存在于 iot-platform 的宿主 ui（AlarmMax/pushPerson），
-- 其它依赖 //studio/lib/biz/iot 的应用既没有页面也没有菜单，于是「告警配置选不到接收人」。
-- 页面已下沉到 studio/packages/iot（iot/alert/recipient/index），菜单随业务库一并下发。
--
-- 约定：
--   * 只改自己这一条入口；父级「告警中心」不存在时整段跳过，不对空库凭空造导航；
--   * 幂等：已有同 component 的入口只做对齐（改名/改路径/启用），不新增重复行；
--   * 不覆盖宿主自己维护的排序以外的字段（图标/权限/缓存策略保持宿主现值）。

DO $iot_alert_recipient$
DECLARE
    alert_root_id BIGINT;
    recipient_id BIGINT;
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

    SELECT "id" INTO recipient_id
    FROM "system_menu"
    WHERE "type" = 2
      AND "component" IN ('iot/alert/recipient/index', 'AlarmMax/pushPerson/index')
    ORDER BY ("component" = 'iot/alert/recipient/index') DESC, "id"
    LIMIT 1;

    IF recipient_id IS NULL THEN
        -- 菜单表 id 不是自增列：在常规数字段内取下一个空位（雪花号段不受影响）。
        SELECT COALESCE(MAX("id"), 5000) + 1 INTO recipient_id
        FROM "system_menu"
        WHERE "id" < 1000000000000;

        INSERT INTO "system_menu" (
            "create_time", "update_time", "creator", "updater", "id", "name", "permission", "type", "sort",
            "parent_id", "path", "icon", "component", "component_name", "status", "visible",
            "keep_alive", "always_show"
        ) VALUES (
            CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 1, 1, recipient_id, '告警接收人', '', 2, 3,
            alert_root_id, 'recipient', 'fa-solid:person-booth', 'iot/alert/recipient/index',
            'IotAlertRecipient', 1, TRUE, TRUE, TRUE
        );
        RETURN;
    END IF;

    UPDATE "system_menu"
    SET "name" = '告警接收人',
        "component" = 'iot/alert/recipient/index',
        "component_name" = 'IotAlertRecipient',
        "status" = 1,
        "visible" = TRUE,
        "update_time" = CURRENT_TIMESTAMP
    WHERE "id" = recipient_id
      AND (
          "component" <> 'iot/alert/recipient/index'
          OR "name" <> '告警接收人'
          OR "status" <> 1
          OR "visible" IS NOT TRUE
      );
END;
$iot_alert_recipient$;
