-- 告警接收人收敛（第二版）：把宿主沿用的 AlarmMax/pushPerson 入口一并改写成页面包的
-- 规范组件路径 iot/alert/recipient/index，并在缺少入口时补一条。
--
-- 告警接收人是 IoT 域的共享能力（告警配置、告警记录、规则联动都引用同一张接收人表）。
--
-- 背景：接收人页面原先只存在于 iot-platform 的宿主 ui（AlarmMax/pushPerson），
-- 其它依赖 //studio/lib/biz/iot 的应用既没有页面也没有菜单，于是「告警配置选不到接收人」。
-- 页面已下沉到 studio/packages/iot（iot/alert/recipient/index），菜单随业务库一并下发。
--
-- 约定：
--   * 已存在同名/同义入口时只做收敛（改名、改组件、启用），不新增第二行；
--   * 需要新建时挂在告警根菜单下：优先 path = alert，其次宿主沿用的 /AlarmMax、/Alarm；
--     三者都没有就整段跳过，不对空库凭空造导航；
--   * 除非新建，不改宿主的排序、图标、权限与缓存策略。

DO $iot_alert_recipient_converge$
DECLARE
    alert_root_id BIGINT;
    recipient_id BIGINT;
BEGIN
    SELECT "id" INTO recipient_id
    FROM "system_menu"
    WHERE "type" = 2
      AND "component" IN ('iot/alert/recipient/index', 'AlarmMax/pushPerson/index')
    ORDER BY ("component" = 'iot/alert/recipient/index') DESC, "id"
    LIMIT 1;

    IF recipient_id IS NOT NULL THEN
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
              OR "component_name" IS DISTINCT FROM 'IotAlertRecipient'
              OR "status" <> 1
              OR "visible" IS NOT TRUE
          );
        RETURN;
    END IF;

    SELECT "id" INTO alert_root_id
    FROM "system_menu"
    WHERE "type" = 1
      AND BTRIM(LOWER("path"), '/') IN ('alert', 'alarmmax', 'alarm')
    ORDER BY CASE BTRIM(LOWER("path"), '/')
                 WHEN 'alert' THEN 0
                 WHEN 'alarmmax' THEN 1
                 ELSE 2
             END,
             "id"
    LIMIT 1;

    IF alert_root_id IS NULL THEN
        RETURN;
    END IF;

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
END;
$iot_alert_recipient_converge$;
