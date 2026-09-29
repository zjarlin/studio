import path from "node:path";
import { createDefaultMenus } from "../templates/admin-shell/src/features/navigation/catalog.mjs";

export const APPLICATION_NAVIGATION_FILE =
  "src/main/resources/db/migration/V20260920_020000__initialize_application_navigation.sql";
export const SQLITE_APPLICATION_NAVIGATION_FILE =
  "src/main/resources/db/migration-sqlite/V20260926_130100__initialize_application_navigation.sql";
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
  ]);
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
