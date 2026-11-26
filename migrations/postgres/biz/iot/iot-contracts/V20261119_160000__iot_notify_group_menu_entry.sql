-- 通知组：告警中心下的新入口（对应页面 iot/alert/notify-group/index）。
--
-- 背景：N8 补齐收件人维护入口。通知策略只声明引用哪些组，成员（用户/角色）统一在本页维护，
-- 与历史「告警接收人」页（旧 iot_push_recipient）职责分离。
--
-- 约定与 V20261119_120000 一致：父级「告警中心」不存在时整段跳过；按 component 幂等对齐；
-- 不改宿主自己维护的图标/权限/缓存策略。

DO $iot_notify_group_menu$
DECLARE
    alert_root_id BIGINT;
    group_id BIGINT;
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

    SELECT "id" INTO group_id
    FROM "system_menu"
    WHERE "type" = 2
      AND "component" = 'iot/alert/notify-group/index'
    ORDER BY "id"
    LIMIT 1;

    IF group_id IS NULL THEN
        SELECT COALESCE(MAX("id"), 5000) + 1 INTO group_id
        FROM "system_menu"
        WHERE "id" < 1000000000000;

        INSERT INTO "system_menu" (
            "create_time", "update_time", "creator", "updater", "id", "name", "permission", "type", "sort",
            "parent_id", "path", "icon", "component", "component_name", "status", "visible",
            "keep_alive", "always_show"
        ) VALUES (
            CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 1, 1, group_id, '通知组', '', 2, 5,
            alert_root_id, 'notify-group', 'fa-solid:users', 'iot/alert/notify-group/index',
            'NotifyGroupPage', 1, TRUE, TRUE, TRUE
        );
    ELSE
        UPDATE "system_menu"
        SET "name" = '通知组',
            "component" = 'iot/alert/notify-group/index',
            "component_name" = 'NotifyGroupPage',
            "path" = 'notify-group',
            "status" = 1,
            "visible" = TRUE,
            "update_time" = CURRENT_TIMESTAMP
        WHERE "id" = group_id
          AND (
              "component" <> 'iot/alert/notify-group/index'
              OR "component_name" <> 'NotifyGroupPage'
              OR BTRIM("path", '/') <> 'notify-group'
              OR "name" <> '通知组'
              OR "status" <> 1
              OR "visible" IS NOT TRUE
          );
    END IF;
END;
$iot_notify_group_menu$;
