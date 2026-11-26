-- 把「告警中心」做成一个可见的顶层文件夹，归入四个相关页面：
--   通知策略 / 通知组 / 告警记录 / 场景联动。
--
-- 背景：5028「告警中心」原本是隐藏目录(status=0、visible=false)，且挂在同样隐藏的
-- 4000「IoT 物联网」下，所以四个页面此前被钉到顶层(parent_id=NULL)才可见。
-- 现在把它提为顶层可见目录，四个页面挂进去，形成导航分组。
--
-- path 保持绝对路径不动：前端路由 resolvePath 对以 '/' 开头的 path 直接使用、
-- 不拼父级（ui/src/router.ts），因此分组后四个页面的 URL 完全不变，零路由风险。
--
-- 关键（与 V20261119_180000 同构）：菜单目录同步会用 defaults(parentId=0/隐藏物联网)
-- 加 overrides 计算 effective。必须同时改写 system_menu_metadata 的 overrides 与 applied，
-- 写死 parentId=5028，否则下次同步会把四个页面拉回顶层。前端 v-meta 与按钮行都不动
-- （避免 metaId 认领冲突）。迁移幂等。

DO $group_alert_menus$
DECLARE
    dir_id BIGINT := 5028;
    row RECORD;
    meta RECORD;
    overrides_json TEXT;
    applied_json TEXT;
BEGIN
    -- 1) 目录 5028 提为顶层可见；path 用独立绝对路径（子页面不依赖它，见上）。
    UPDATE "system_menu"
    SET "parent_id" = NULL,
        "path" = '/iot/alert-center',
        "status" = 1,
        "visible" = TRUE,
        "update_time" = CURRENT_TIMESTAMP
    WHERE "id" = dir_id
      AND ("parent_id" IS NOT NULL OR "path" IS DISTINCT FROM '/iot/alert-center'
           OR "status" <> 1 OR "visible" IS NOT TRUE);

    -- 2) 四个页面挂到目录 5028 下；path 保持各自绝对路径不变。
    FOR row IN
        SELECT "id"
        FROM "system_menu"
        WHERE "component" IN (
            'iot/alert/notify-policy/index',
            'iot/alert/notify-group/index',
            'iot/alert/record/index',
            'iot/rule/engine/index'
        )
          AND "parent_id" IS DISTINCT FROM dir_id
    LOOP
        UPDATE "system_menu"
        SET "parent_id" = dir_id,
            "update_time" = CURRENT_TIMESTAMP
        WHERE "id" = row.id;

        -- 3) 元数据覆盖：写死 parentId=5028，保留 path 与其它覆盖键。按钮行(#btn-)不动。
        FOR meta IN
            SELECT "id", "overrides", "applied"
            FROM "system_menu_metadata"
            WHERE "menu_id" = row.id
              AND "id" NOT LIKE '%#btn-%'
        LOOP
            overrides_json := (
                SELECT jsonb_object_agg(key, value)::text
                FROM (
                    SELECT key, value
                    FROM jsonb_each(COALESCE(meta.overrides, '{}')::jsonb)
                    WHERE key <> 'parentId'
                    UNION ALL
                    SELECT 'parentId', to_jsonb(dir_id::text)
                ) merged
            );
            applied_json := (
                SELECT jsonb_object_agg(key, value)::text
                FROM (
                    SELECT key, value
                    FROM jsonb_each(COALESCE(meta.applied, '{}')::jsonb)
                    WHERE key <> 'parentId'
                    UNION ALL
                    SELECT 'parentId', to_jsonb(dir_id::text)
                ) merged
            );

            UPDATE "system_menu_metadata"
            SET "overrides" = overrides_json,
                "applied" = applied_json,
                "active" = TRUE
            WHERE "id" = meta.id
              AND ("overrides" <> overrides_json OR "applied" <> applied_json OR "active" IS NOT TRUE);
        END LOOP;
    END LOOP;
END;
$group_alert_menus$;
