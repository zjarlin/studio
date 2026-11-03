import path from "node:path";
import { createDefaultMenus } from "../templates/admin-shell/src/features/navigation/catalog.mjs";
import { shippedViewPrefixes } from "./frontend-page-packages.js";

export const APPLICATION_NAVIGATION_FILE =
  "src/main/resources/db/migration/V20260920_020000__initialize_application_navigation.sql";
export const SQLITE_APPLICATION_NAVIGATION_FILE =
  "src/main/resources/db/migration-sqlite/V20260926_130100__initialize_application_navigation.sql";
// 引导菜单（系统/基础设施/演示模块）是平台种子，比应用真正下发的页面多得多；
// 初始化后立刻按页面包收敛一次，避免新应用左侧出现点不开的「产品 / 库存 / CRM」。
export const UNSUPPORTED_MENU_CLEANUP_FILE =
  "src/main/resources/db/migration/V20260920_030000__disable_unsupported_menus.sql";
export const SQLITE_UNSUPPORTED_MENU_CLEANUP_FILE =
  "src/main/resources/db/migration-sqlite/V20260926_130200__disable_unsupported_menus.sql";
const MENU_ID_BASE = 9000000000000;

function sqlString(value) {
  return `'${value.replaceAll("'", "''")}'`;
}

function applicationMenus() {
  const menus = createDefaultMenus();
  const root = (route) =>
    menus.find((menu) => menu.parentId === 0 && menu.path.replace(/^\/+|\/+$/g, "") === route);
  const home = root("home");
  const examples = root("examples");
  if (!home || !examples) {
    throw new Error("application menu catalog requires home and examples roots");
  }
  const children = menus
    .filter((menu) => menu.parentId === examples.id)
    .sort((left, right) => left.sort - right.sort || left.id - right.id);
  return [home, examples, ...children].map((menu) => {
    const id = MENU_ID_BASE + menu.id;
    if (!Number.isSafeInteger(id)) {
      throw new Error("application menu catalog id exceeds the safe integer range");
    }
    const parentPath = menu.parentId === 0 ? undefined : examples.path.replace(/^\/+|\/+$/g, "");
    const fullPath = parentPath
      ? `/${parentPath}/${menu.path}`
      : `/${menu.path.replace(/^\/+|\/+$/g, "")}`;
    return { ...menu, id, parentPath, fullPath };
  });
}

function renderApplicationNavigation() {
  const values = applicationMenus()
    .map(
      (menu) =>
        `        (${[
          menu.id,
          menu.parentPath === undefined ? "NULL" : sqlString(menu.parentPath),
          sqlString(menu.path),
          sqlString(menu.fullPath),
          sqlString(menu.name),
          sqlString(menu.permission),
          menu.type,
          menu.sort,
          sqlString(menu.icon),
          sqlString(menu.component),
          menu.status,
          menu.visible ? "TRUE" : "FALSE",
          menu.keepAlive ? "TRUE" : "FALSE",
          menu.alwaysShow ? "TRUE" : "FALSE",
        ].join(", ")})`,
    )
    .join(",\n");
  return `-- 首页与示例菜单来自前端默认菜单目录；系统管理和基础设施继续使用平台种子。
-- 只补充缺失路由，保留已有菜单的名称、显隐、状态及授权；预留编号冲突时明确失败。
DO $application_navigation$
DECLARE
    seed RECORD;
    target_parent BIGINT;
    matched_count BIGINT;
BEGIN
    FOR seed IN
        SELECT * FROM (VALUES
${values}
        ) AS application_menu (
            id, parent_path, path, full_path, name, permission, type, sort,
            icon, component, status, visible, keep_alive, always_show
        )
        ORDER BY parent_path NULLS FIRST, sort, id
    LOOP
        target_parent := 0;
        IF seed.parent_path IS NOT NULL THEN
            SELECT COUNT(*), MIN("id") INTO matched_count, target_parent
            FROM "system_menu"
            WHERE COALESCE("parent_id", 0) = 0
              AND "type" IN (1, 2)
              AND BTRIM("path", '/') = seed.parent_path;
            IF matched_count <> 1 THEN
                RAISE EXCEPTION '应用菜单父路由 % 需要唯一的根菜单，实际找到 % 条', seed.parent_path, matched_count;
            END IF;
        END IF;

        IF EXISTS (
            SELECT 1 FROM "system_menu"
            WHERE "id" = seed.id
              AND (
                  "type" IN (1, 2)
                  AND COALESCE("parent_id", 0) = target_parent
                  AND CASE WHEN seed.parent_path IS NULL
                      THEN BTRIM("path", '/') = BTRIM(seed.path, '/')
                      ELSE "path" = seed.path OR "path" = seed.full_path
                  END
              ) IS NOT TRUE
        ) THEN
            RAISE EXCEPTION '应用菜单预留编号 % 已被其他路由占用，目标路由 %', seed.id, seed.full_path;
        END IF;

        SELECT COUNT(*) INTO matched_count
        FROM "system_menu"
        WHERE "type" IN (1, 2)
          AND COALESCE("parent_id", 0) = target_parent
          AND CASE WHEN seed.parent_path IS NULL
              THEN BTRIM("path", '/') = BTRIM(seed.path, '/')
              ELSE "path" = seed.path OR "path" = seed.full_path
          END;
        IF matched_count > 1 THEN
            RAISE EXCEPTION '应用菜单路由 % 在父菜单 % 下不唯一', seed.full_path, target_parent;
        END IF;
        IF matched_count = 0 THEN
            INSERT INTO "system_menu" (
                "id", "parent_id", "path", "name", "permission", "type", "sort",
                "icon", "component", "status", "visible", "keep_alive", "always_show",
                "create_time", "update_time"
            ) VALUES (
                seed.id, target_parent, seed.path, seed.name, seed.permission, seed.type, seed.sort,
                seed.icon, seed.component, seed.status, seed.visible, seed.keep_alive, seed.always_show,
                CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
            );
        END IF;
    END LOOP;
END;
$application_navigation$;
`;
}

export function applicationNavigationFiles(applicationDirectory) {
  return new Map([
    [path.join(applicationDirectory, APPLICATION_NAVIGATION_FILE), renderApplicationNavigation()],
    [path.join(applicationDirectory, SQLITE_APPLICATION_NAVIGATION_FILE), renderSqliteNavigation()],
    [path.join(applicationDirectory, UNSUPPORTED_MENU_CLEANUP_FILE), renderUnsupportedMenuCleanup()],
    [
      path.join(applicationDirectory, SQLITE_UNSUPPORTED_MENU_CLEANUP_FILE),
      renderSqliteUnsupportedMenuCleanup(),
    ],
  ]);
}

// 宿主页面只有三类真正存在：页面包下发的 views、应用自有页面、元数据生成页。
// 其余种子菜单（yudao 演示模块与尚未下发的系统页）点进去没有页面，统一停用。
function shippedPagePrefixes() {
  return [
    ...shippedViewPrefixes().map((prefix) => `${prefix}/`),
    // 应用自有页面；历史生成目录 generated/ 保留，兼容旧版生成器产出。
    "home/",
    "examples/",
    "generated/",
    "iot/",
  ];
}

// 元数据生成页的 component 是 `<类名>/index`，类名任取、无法用路径前缀判别；
// 菜单种子固定写 component_name = `<类名>Generated`，用它判定这条菜单指向生成页。
function generatedMenuClause() {
  return `"component_name" LIKE ${sqlString("%Generated")}`;
}

function renderUnsupportedMenuCleanup() {
  const allowClause = shippedPagePrefixes()
    .map((prefix) => `"component" LIKE ${sqlString(`${prefix}%`)}`)
    .concat(generatedMenuClause())
    .join("\n      OR ");
  return `-- 应用壳只保留真正下发页面的菜单：studio/packages 页面包 + 应用自有页面 + 元数据生成页。
-- 平台种子另外带了一批 yudao 演示模块（crm / erp / mall / bpm / pay / ai / member / mp / report / oa）
-- 和尚未下发的系统页（mail / sms / tenant / oauth2 / social / notice / area / job ...）。
-- 它们在新应用里没有对应页面，点进去是空的，还会让人误以为「产品 / 设备 / 告警」另有第二套实现。
-- 这里只停用（status/visible），数据保留可回滚；应用需要时用自己的迁移重新启用。
UPDATE "system_menu"
SET "status" = 0,
    "visible" = FALSE,
    "update_time" = CURRENT_TIMESTAMP
WHERE "type" = 2
  AND "status" = 1
  AND NOT (
${allowClause}
  );

-- 目录（type=1）与空组件的分组菜单自己不带页面：可见子项被清空后一并隐藏，
-- 自底向上直到没有变化。
DO $unsupported_menu_directories$
DECLARE
    hidden INTEGER;
BEGIN
    LOOP
        UPDATE "system_menu" parent
        SET "status" = 0,
            "visible" = FALSE,
            "update_time" = CURRENT_TIMESTAMP
        WHERE (parent."type" = 1 OR COALESCE(BTRIM(parent."component"), '') = '')
          AND parent."status" = 1
          AND NOT EXISTS (
              SELECT 1
              FROM "system_menu" child
              WHERE child."parent_id" = parent."id"
                AND child."status" = 1
                AND child."visible" = TRUE
          );
        GET DIAGNOSTICS hidden = ROW_COUNT;
        EXIT WHEN hidden = 0;
    END LOOP;
END;
$unsupported_menu_directories$;
`;
}

// 桌面端（SQLite）用同一份规则；SQLite 没有 DO 块，目录逐层隐藏写死三层。
function renderSqliteUnsupportedMenuCleanup() {
  const allowClause = shippedPagePrefixes()
    .map((prefix) => `"component" LIKE ${sqlString(`${prefix}%`)}`)
    .concat(generatedMenuClause())
    .join("\n      OR ");
  const hideEmptyDirectories = `UPDATE "system_menu" AS parent
SET "status" = 0,
    "visible" = 0,
    "update_time" = CURRENT_TIMESTAMP
WHERE (parent."type" = 1 OR COALESCE(TRIM(parent."component"), '') = '')
  AND parent."status" = 1
  AND NOT EXISTS (
      SELECT 1
      FROM "system_menu" AS child
      WHERE child."parent_id" = parent."id"
        AND child."status" = 1
        AND child."visible" = 1
  );`;
  return `-- 与 PostgreSQL 迁移同一条规则：只保留真正下发页面的菜单（页面包 + 应用自有 + 生成页），
-- 其余平台种子菜单（crm / erp / mall / bpm / pay / ai / member / mp / report 等）停用保留。
UPDATE "system_menu"
SET "status" = 0,
    "visible" = 0,
    "update_time" = CURRENT_TIMESTAMP
WHERE "type" = 2
  AND "status" = 1
  AND NOT (
${allowClause}
  );

${hideEmptyDirectories}

${hideEmptyDirectories}

${hideEmptyDirectories}
`;
}

function renderSqliteNavigation() {
  const menus = createDefaultMenus();
  const byId = new Map(menus.map((menu) => [menu.id, menu]));
  const statements = menus.map((menu) => {
    const parent = byId.get(menu.parentId);
    const parentMatch = parent
      ? `COALESCE(parent_id, 0) = 0 AND type IN (1, 2) AND trim(path, '/') = ${sqlString(parent.path.replace(/^\/+|\/+$/g, ""))}`
      : undefined;
    const parentId = parent ? `(SELECT id FROM system_menu WHERE ${parentMatch})` : "0";
    const id = MENU_ID_BASE + menu.id;
    const match = `COALESCE(parent_id, 0) = ${parentId} AND type IN (1, 2) AND trim(path, '/') = ${sqlString(menu.path.replace(/^\/+|\/+$/g, ""))}`;
    return `${parent ? `INSERT INTO studio_menu_guard SELECT CASE WHEN (SELECT count(*) FROM system_menu WHERE ${parentMatch}) = 1 THEN 1 ELSE 0 END;\n` : ""}
INSERT INTO studio_menu_guard SELECT CASE WHEN
    (SELECT count(*) FROM system_menu WHERE ${match}) <= 1
    AND NOT EXISTS (SELECT 1 FROM system_menu WHERE id = ${id} AND COALESCE((${match}), 0) = 0)
    THEN 1 ELSE 0 END;
INSERT INTO system_menu (id, parent_id, path, name, permission, type, sort, icon, component, status, visible, keep_alive, always_show, create_time, update_time)
SELECT ${id}, ${parentId}, ${sqlString(menu.path)}, ${sqlString(menu.name)}, ${sqlString(menu.permission)}, ${menu.type}, ${menu.sort}, ${sqlString(menu.icon)}, ${sqlString(menu.component)}, ${menu.status}, ${Number(menu.visible)}, ${Number(menu.keepAlive)}, ${Number(menu.alwaysShow)}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM system_menu WHERE ${match});`;
  });
  return `-- SQLite 首次导航来自与前端相同的菜单目录；保留已有路由设置，冲突时回滚迁移。
CREATE TEMP TABLE studio_menu_guard (valid INTEGER NOT NULL CHECK (valid = 1));
${statements.join("\n\n")}
DROP TABLE studio_menu_guard;
`;
}
