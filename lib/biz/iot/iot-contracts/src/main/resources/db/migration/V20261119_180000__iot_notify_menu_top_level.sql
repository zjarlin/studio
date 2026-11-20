-- 通知策略/通知组菜单可见性修正：从隐藏的目录节点提升到顶层。
--
-- 背景：V20261119_120000/160000 把两个页面挂到「告警中心」path=alert、status=0 下；
-- 而 permission-meta 目录同步又按 v-meta parentName='物联网' 把它们改挂到 4000「IoT 物联网」
--（同样 status=0）。两者都是隐藏目录，导致导航树里整棵子树不可见。
-- 对照：告警记录/告警接收人这些可见入口都是 parent_id IS NULL 的顶层菜单，path 为绝对路径。
--
-- 本迁移做两件事（幂等）：
--   １）把两个菜单固定为顶层（parent_id=NULL）+ 绝对路径，与告警记录口径一致；
--   ２）同步改写 system_menu_metadata 的 overrides/applied，使下一次目录同步
--      按人工覆盖保留 parentId=0 与绝对路径，不再回退到隐藏目录。
-- 只动这两个 component 的入口；父级/其它菜单不受影响。

DO $iot_notify_menu_top$
DECLARE
    row RECORD;
    new_path TEXT;
    meta RECORD;
    overrides_json TEXT;
    applied_json TEXT;
BEGIN
    FOR row IN
        SELECT "id", "component", "name"
        FROM "system_menu"
        WHERE "type" = 2
          AND "component" IN ('iot/alert/notify-policy/index', 'iot/alert/notify-group/index')
    LOOP
        new_path := CASE row.component
            WHEN 'iot/alert/notify-policy/index' THEN '/iot/alert/notify-policy'
            WHEN 'iot/alert/notify-group/index' THEN '/iot/alert/notify-group'
        END;

        UPDATE "system_menu"
        SET "parent_id" = NULL,
            "path" = new_path,
            "status" = 1,
            "visible" = TRUE,
            "update_time" = CURRENT_TIMESTAMP
        WHERE "id" = row.id
          AND ("parent_id" IS NOT NULL OR "path" <> new_path OR "status" <> 1 OR "visible" IS NOT TRUE);

        -- 目录同步的人工覆盖：把 parentId=0 与绝对路径写入 overrides，
        -- 并让 applied 与当前库状态一致，避免 captureOverrides 再次把它们当成默认值差异。
        FOR meta IN
            SELECT "id", "overrides", "defaults"
            FROM "system_menu_metadata"
            WHERE "menu_id" = row.id
        LOOP
            overrides_json := COALESCE(meta.overrides, '{}');
            -- 先移除可能存在的旧 parentId/path 键，再追加顶层值（jsonb 对象合并，后者覆盖前者）。
            overrides_json := (
                SELECT jsonb_object_agg(key, value)::text
                FROM (
                    SELECT key, value
                    FROM jsonb_each(overrides_json::jsonb)
                    WHERE key NOT IN ('parentId', 'path')
                    UNION ALL
                    SELECT 'parentId', to_jsonb('0'::text)
                    UNION ALL
                    SELECT 'path', to_jsonb(new_path)
                ) merged
            );

            applied_json := (
                SELECT jsonb_object_agg(key, value)::text
                FROM (
                    SELECT key, value
                    FROM jsonb_each(COALESCE(meta.defaults, '{}')::jsonb)
                    WHERE key NOT IN ('parentId', 'path')
                    UNION ALL
                    SELECT 'parentId', to_jsonb('0'::text)
                    UNION ALL
                    SELECT 'path', to_jsonb(new_path)
                ) merged
            );

            UPDATE "system_menu_metadata"
            SET "overrides" = overrides_json,
                "applied" = applied_json,
                "active" = TRUE
            WHERE "id" = meta.id
              AND ("overrides" <> overrides_json OR "applied" <> applied_json);
        END LOOP;
    END LOOP;
END;
$iot_notify_menu_top$;
