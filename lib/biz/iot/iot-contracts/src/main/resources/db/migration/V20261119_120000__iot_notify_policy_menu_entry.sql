-- 通知策略：告警中心下的新入口（对应页面 iot/alert/notify-policy/index）。
--
-- 背景：告警配置（iot/alert/config/index）与场景联动动作里的弹窗/通知，是同一未完成能力的两套入口。
-- 三层分层后收件人/渠道/模板只在通知策略定义一次；本迁移把新页面挂进告警中心，并停用旧的
-- 「告警配置」入口（保留数据与权限点，N10 再退役），避免两套配置入口并存误导用户。
--
-- 约定：
--   * 只改自己这一条入口；父级「告警中心」不存在时整段跳过，不对空库凭空造导航；
--   * 幂等：已有同 component 的入口只做对齐（改名/改路径/启用），不新增重复行；
--   * 不覆盖宿主自己维护的图标/权限/缓存策略。

DO $iot_notify_policy_menu$
DECLARE
    alert_root_id BIGINT;
    policy_id BIGINT;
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

    SELECT "id" INTO policy_id
    FROM "system_menu"
    WHERE "type" = 2
      AND "component" = 'iot/alert/notify-policy/index'
    ORDER BY "id"
    LIMIT 1;

    IF policy_id IS NULL THEN
        -- 菜单表 id 不是自增列：在常规数字段内取下一个空位（雪花号段不受影响）。
        SELECT COALESCE(MAX("id"), 5000) + 1 INTO policy_id
        FROM "system_menu"
        WHERE "id" < 1000000000000;

        INSERT INTO "system_menu" (
            "create_time", "update_time", "creator", "updater", "id", "name", "permission", "type", "sort",
            "parent_id", "path", "icon", "component", "component_name", "status", "visible",
            "keep_alive", "always_show"
        ) VALUES (
            CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 1, 1, policy_id, '通知策略', '', 2, 4,
            alert_root_id, 'notify-policy', 'fa-solid:bell', 'iot/alert/notify-policy/index',
            'NotifyPolicyPage', 1, TRUE, TRUE, TRUE
        );
    ELSE
        UPDATE "system_menu"
        SET "name" = '通知策略',
            "component" = 'iot/alert/notify-policy/index',
            "component_name" = 'NotifyPolicyPage',
            "path" = 'notify-policy',
            "status" = 1,
            "visible" = TRUE,
            "update_time" = CURRENT_TIMESTAMP
        WHERE "id" = policy_id
          AND (
              "component" <> 'iot/alert/notify-policy/index'
              OR "component_name" <> 'NotifyPolicyPage'
              OR BTRIM("path", '/') <> 'notify-policy'
              OR "name" <> '通知策略'
              OR "status" <> 1
              OR "visible" IS NOT TRUE
          );
    END IF;

    -- 旧入口停用而非删除：数据与权限点保留到 N10 统一退役，避免不可回滚。
    UPDATE "system_menu"
    SET "status" = 0,
        "visible" = FALSE,
        "update_time" = CURRENT_TIMESTAMP
    WHERE "type" = 2
      AND "component" = 'iot/alert/config/index'
      AND ("status" <> 0 OR "visible" IS NOT FALSE);
END;
$iot_notify_policy_menu$;
