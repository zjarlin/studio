-- 隐藏「告警接收人」旧入口（仅隐藏，保留页面代码与数据表，可随时恢复）。
--
-- 背景：通知组 / 通知策略已取代旧的 push_recipient 配置。运行时投递链路
-- （NotifyContactResolver）只从通知组成员解析联系人，对 iot_push_recipient 0 引用；
-- 旧数据已由 V20261119_140000 迁成通知组成员。保留入口会让用户误以为在此加人即可收告警。
--
-- 做法与「告警配置」页退役口径一致（幂等）：
--   1) system_menu 该页面行置 status=0 / visible=false；
--   2) system_menu_metadata 的 overrides 与 applied 写死 status=0 / visible=false。
--      这样 /system/menu/metadata/sync 依据 defaults(status=1) + overrides(status=0)
--      仍得到隐藏态，不会因前端仍声明该页面而被重新激活；按钮行不动（父页面隐藏后侧栏不可见）。

DO $iot_retire_recipient_menu$
DECLARE
    menu RECORD;
    meta RECORD;
    overrides_json TEXT;
    applied_json TEXT;
BEGIN
    FOR menu IN
        SELECT "id"
        FROM "system_menu"
        WHERE "type" = 2
          AND "component" = 'iot/alert/recipient/index'
    LOOP
        UPDATE "system_menu"
        SET "status" = 0,
            "visible" = FALSE,
            "update_time" = CURRENT_TIMESTAMP
        WHERE "id" = menu.id
          AND ("status" <> 0 OR "visible" IS NOT FALSE);

        FOR meta IN
            SELECT "id", "overrides", "applied"
            FROM "system_menu_metadata"
            WHERE "menu_id" = menu.id
              AND "id" NOT LIKE '%#btn-%'
        LOOP
            -- 保留其它覆盖键，仅覆盖 status / visible 为隐藏值（字符串，与 defaults 同构）。
            overrides_json := (
                SELECT jsonb_object_agg(key, value)::text
                FROM (
                    SELECT key, value
                    FROM jsonb_each(COALESCE(meta.overrides, '{}')::jsonb)
                    WHERE key NOT IN ('status', 'visible')
                    UNION ALL
                    SELECT 'status', to_jsonb('0'::text)
                    UNION ALL
                    SELECT 'visible', to_jsonb('false'::text)
                ) merged
            );
            -- applied 同步写死，使 captureOverrides 不再把隐藏态当成「新差异」回写。
            applied_json := (
                SELECT jsonb_object_agg(key, value)::text
                FROM (
                    SELECT key, value
                    FROM jsonb_each(COALESCE(meta.applied, '{}')::jsonb)
                    WHERE key NOT IN ('status', 'visible')
                    UNION ALL
                    SELECT 'status', to_jsonb('0'::text)
                    UNION ALL
                    SELECT 'visible', to_jsonb('false'::text)
                ) merged
            );

            UPDATE "system_menu_metadata"
            SET "overrides" = overrides_json,
                "applied" = applied_json
            WHERE "id" = meta.id
              AND ("overrides" <> overrides_json OR "applied" <> applied_json);
        END LOOP;
    END LOOP;
END;
$iot_retire_recipient_menu$;
