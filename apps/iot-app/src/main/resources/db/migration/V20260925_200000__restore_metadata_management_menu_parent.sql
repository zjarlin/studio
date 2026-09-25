-- 元数据子页在 V20260924_120000 中直接挂到父目录 6200，但 6200 是“基础设施 > 元数据管理”的
-- 预留菜单，早已被应用数据边界迁移 V20260818_020000 删除（/infra/metadata 不在保留前缀内）。
-- 父目录缺失时，鉴权菜单树会把 6210~6219 判定为无父顶级入口，于是十个页面被拉散到根菜单。
-- 本迁移按原始预留位置恢复 6200 目录、重新收拢子页并补齐角色授权，不覆盖子页既有 path/component。
--
-- 仅当元数据子页确实存在时才把 6200 归一化为目录，避免在未安装元数据页面包的宿主里
-- 把 6200 原有的单页配置改坏；脚本可重复执行。

INSERT INTO "system_menu" (
    "create_time", "update_time", "id", "creator", "updater", "name", "permission", "type", "sort",
    "parent_id", "path", "icon", "component", "component_name", "status", "visible",
    "keep_alive", "always_show"
)
SELECT
    CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 6200, 1, 1, '元数据管理', '', 1, 9,
    -- 原始预留位置是“基础设施”下的目录；该根缺失时退回顶级，避免挂到不存在的父节点。
    COALESCE((SELECT parent."id" FROM "system_menu" parent WHERE parent."id" = 2), 0),
    'metadata', 'ep:collection', NULL, NULL, 1, TRUE, TRUE, TRUE
WHERE EXISTS (
    SELECT 1
    FROM "system_menu" child
    WHERE child."id" IN (6210, 6211, 6212, 6213, 6214, 6215, 6216, 6217, 6218, 6219)
)
ON CONFLICT ("id") DO UPDATE SET
    "name" = EXCLUDED."name",
    "type" = EXCLUDED."type",
    "sort" = EXCLUDED."sort",
    "parent_id" = EXCLUDED."parent_id",
    "path" = EXCLUDED."path",
    "icon" = EXCLUDED."icon",
    "component" = EXCLUDED."component",
    "component_name" = EXCLUDED."component_name",
    "status" = 1,
    "visible" = TRUE,
    "keep_alive" = EXCLUDED."keep_alive",
    "always_show" = EXCLUDED."always_show",
    "update_time" = CURRENT_TIMESTAMP;

-- 子页保留既有 path/component，仅归一化父级、状态和可见性。
UPDATE "system_menu"
SET "parent_id" = 6200,
    "status" = 1,
    "visible" = TRUE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "id" IN (6210, 6211, 6212, 6213, 6214, 6215, 6216, 6217, 6218, 6219);

-- 目录不需要按钮级权限，避免历史权限码重新出现在非超级管理员菜单里。
UPDATE "system_menu"
SET "status" = 0,
    "visible" = FALSE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "parent_id" = 6200
  AND "type" = 3;

-- 已授权任一子页的角色必须同时授权父目录，否则鉴权树仍会把子页提升为顶级入口。
-- 父目录不存在时跳过，避免在无元数据页面包的宿主中留下悬空授权。
INSERT INTO "role_menu_mapping" ("role_id", "menu_id")
SELECT subject."role_id", 6200
FROM (
    SELECT DISTINCT mapping."role_id"
    FROM "role_menu_mapping" mapping
    WHERE mapping."menu_id" IN (6210, 6211, 6212, 6213, 6214, 6215, 6216, 6217, 6218, 6219)
    UNION
    SELECT role."id"
    FROM "system_role" role
    WHERE role."id" = 1
) subject
WHERE EXISTS (
    SELECT 1
    FROM "system_menu" parent
    WHERE parent."id" = 6200
)
ON CONFLICT DO NOTHING;
