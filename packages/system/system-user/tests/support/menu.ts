import type { DbConnection } from '@zjarlin/platform-db/backend'
import { sqljsDriver } from '@zjarlin/platform-db/drivers'
import { SYSTEM_ENTITIES } from '@zjarlin/entity-model/backend'

/**
 * 菜单**写侧**（通用 CRUD + 树写）用的真 sql.js 夹具。
 *
 * 与 `support/database.ts`（目录同步的三张表）和 `support/dept.ts`（部门）分开是
 * 刻意的：写侧要断言的列比目录同步多得多 —— `updater` / `creator` / 两个时间戳
 * 都会被写、都会被读，而 `support/database.ts` 的 `insertMenu` 把
 * `create_time` 写死成 `2026-01-01 00:00:00`（那是目录同步的口径）。
 *
 * 列集合逐字对齐 PostgreSQL 真库（`\d system_menu` / `\d system_users` /
 * `\d system_menu_metadata` / `\d role_menu_mapping` / `\d system_dict_data`）：
 * 18 / 28 / 7 / 2 / 7 列，顺序照真库。
 *
 * `system_users` 只保留读侧真正会用到的列 —— 菜单写侧的 `creator` / `updater`
 * 内联对象只取 `id`、两个时间戳与 `status` 的字典翻译，多建 20 列会让「哪一列
 * 真的被读了」变得看不出来。**但 `status` / `username` / `user_type` 必须在**：
 * 它们是非空列，`creator` 的标量写入要能落库。
 */
const SCHEMA = `
CREATE TABLE system_menu (
  create_time TEXT NOT NULL,
  update_time TEXT,
  id INTEGER PRIMARY KEY,
  updater INTEGER,
  creator INTEGER,
  name TEXT NOT NULL,
  permission TEXT,
  type INTEGER NOT NULL,
  sort INTEGER NOT NULL,
  parent_id INTEGER,
  path TEXT,
  icon TEXT,
  component TEXT,
  component_name TEXT,
  status INTEGER NOT NULL,
  visible INTEGER,
  keep_alive INTEGER,
  always_show INTEGER
);
CREATE TABLE system_menu_metadata (
  id TEXT PRIMARY KEY,
  application TEXT NOT NULL,
  menu_id INTEGER NOT NULL UNIQUE,
  defaults TEXT NOT NULL,
  overrides TEXT NOT NULL,
  applied TEXT NOT NULL,
  active INTEGER NOT NULL
);
CREATE TABLE role_menu_mapping (
  role_id INTEGER NOT NULL,
  menu_id INTEGER NOT NULL REFERENCES system_menu(id)
);
CREATE TABLE system_users (
  create_time TEXT NOT NULL,
  update_time TEXT,
  id INTEGER PRIMARY KEY,
  updater INTEGER,
  creator INTEGER,
  tenant_id INTEGER,
  status INTEGER NOT NULL,
  username TEXT NOT NULL,
  nickname TEXT,
  user_type INTEGER NOT NULL
);
CREATE TABLE system_dict_data (
  id INTEGER PRIMARY KEY, dict_type TEXT NOT NULL, label TEXT NOT NULL,
  value TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE lowcode_runtime_contract (
  contract_key TEXT PRIMARY KEY,
  target_module TEXT NOT NULL,
  route_config TEXT,
  contract_config TEXT
);
`

/** 纯内存 sql.js 连接（不挂 `location`，不会落盘）。 */
export async function openMenuWriteSqlite(): Promise<DbConnection> {
  const db = await sqljsDriver.connect({
    host: '127.0.0.1',
    port: 5432,
    database: '',
    user: '',
    password: '',
    logging: false,
    connectTimeoutMillis: 10_000,
  })
  // 必须逐条执行：`db.query()` 底层只跑串里的第一条语句。
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) {
      await db.query(trimmed)
    }
  }
  // **实体元数据必须先于任何读注册**：本包的写侧全部走 `repoOf(manager, …)`。
  await db.setEntities([...SYSTEM_ENTITIES])
  return db
}

/**
 * 写一行菜单（直接插表，不经过被测接口）。
 *
 * `parent_id` 用 `parentId ?? null` 而不是 `parentId ?? 0`：真库里根菜单的
 * `parent_id` 是 NULL，另一种（`0`）虽然存在但是历史脏数据，两种必须能分别造。
 */
export async function insertMenuRow(
  db: DbConnection,
  input: {
    readonly id: number
    readonly name: string
    readonly type?: number
    readonly sort?: number
    readonly parentId?: number | null
    readonly path?: string | null
    readonly component?: string | null
    readonly componentName?: string | null
    readonly icon?: string | null
    readonly permission?: string | null
    readonly status?: number
    readonly visible?: boolean | null
    readonly keepAlive?: boolean | null
    readonly alwaysShow?: boolean | null
    readonly createTime?: string
    readonly updateTime?: string | null
    readonly creator?: number | null
    readonly updater?: number | null
  },
): Promise<void> {
  await db.query(
    `INSERT INTO system_menu
      (id, create_time, update_time, creator, updater, name, permission, type, sort, parent_id,
       path, icon, component, component_name, status, visible, keep_alive, always_show)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.id,
      input.createTime ?? '2026-01-01 00:00:00',
      input.updateTime ?? null,
      input.creator ?? null,
      input.updater ?? null,
      input.name,
      input.permission ?? null,
      input.type ?? 2,
      input.sort ?? 1,
      input.parentId ?? null,
      input.path ?? null,
      input.icon ?? null,
      input.component ?? null,
      input.componentName ?? null,
      input.status ?? 1,
      input.visible === undefined ? null : Number(input.visible),
      input.keepAlive === undefined ? null : Number(input.keepAlive),
      input.alwaysShow === undefined ? null : Number(input.alwaysShow),
    ],
  )
}

/** 写一行用户（`creator` / `updater` 的内联对象要用它）。 */
export async function insertUserRow(
  db: DbConnection,
  input: {
    readonly id: number
    readonly username: string
    readonly nickname?: string | null
    readonly status?: number
    readonly userType?: number
    readonly createTime?: string
    readonly updateTime?: string | null
    readonly tenantId?: number | null
  },
): Promise<void> {
  await db.query(
    `INSERT INTO system_users
      (id, create_time, update_time, tenant_id, status, username, nickname, user_type)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.id,
      input.createTime ?? '2026-01-01 00:00:00',
      input.updateTime ?? null,
      input.tenantId ?? null,
      input.status ?? 1,
      input.username,
      input.nickname ?? null,
      input.userType ?? 2,
    ],
  )
}

/** `system_menu_metadata` 的一行（`overrides` 写一个探针键）。 */
export async function insertMetadataRow(
  db: DbConnection,
  input: {
    readonly id: string
    readonly menuId: number
    readonly application?: string
    readonly defaults?: string
    readonly overrides?: string
    readonly applied?: string
    readonly active?: boolean
  },
): Promise<void> {
  await db.query(
    `INSERT INTO system_menu_metadata
      (id, application, menu_id, defaults, overrides, applied, active)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      input.id,
      input.application ?? 'probe',
      input.menuId,
      input.defaults ?? '{}',
      input.overrides ?? '{}',
      input.applied ?? '{}',
      Number(input.active ?? true),
    ],
  )
}

/** 写一行角色-菜单授权。 */
export async function insertRoleMapping(
  db: DbConnection,
  roleId: number,
  menuId: number,
): Promise<void> {
  await db.query('INSERT INTO role_menu_mapping (role_id, menu_id) VALUES (?, ?)', [roleId, menuId])
}

/** `system_menu` 的一行（断言「落库到底是什么」用，不经过被测代码）。 */
export async function readMenuRow(
  db: DbConnection,
  id: number,
): Promise<Record<string, unknown> | null> {
  const result = await db.query<Record<string, unknown>>(
    `SELECT id, name, permission, type, sort, parent_id, path, icon, component,
            component_name, status, visible, keep_alive, always_show,
            creator, updater, create_time, update_time
     FROM system_menu WHERE id = ?`,
    [id],
  )
  return result.rows[0] ?? null
}

/** `role_menu_mapping` 的菜单编号集合。 */
export async function readMappedMenuIds(db: DbConnection, roleId: number): Promise<readonly number[]> {
  const result = await db.query<{ menu_id: unknown }>(
    'SELECT menu_id FROM role_menu_mapping WHERE role_id = ? ORDER BY menu_id',
    [roleId],
  )
  return result.rows.map((row) => Number(row.menu_id))
}

/** `system_menu_metadata.overrides`（无行时回 `null`）。 */
export async function readOverrides(
  db: DbConnection,
  menuId: number,
): Promise<Record<string, string> | null> {
  const result = await db.query<{ overrides: unknown }>(
    'SELECT overrides FROM system_menu_metadata WHERE menu_id = ?',
    [menuId],
  )
  const raw = result.rows[0]?.overrides
  return raw === undefined || raw === null ? null : JSON.parse(String(raw)) as Record<string, string>
}

/** `system_menu_metadata.applied`（无行时回 `null`）。 */
export async function readApplied(
  db: DbConnection,
  menuId: number,
): Promise<Record<string, string> | null> {
  const result = await db.query<{ applied: unknown }>(
    'SELECT applied FROM system_menu_metadata WHERE menu_id = ?',
    [menuId],
  )
  const raw = result.rows[0]?.applied
  return raw === undefined || raw === null ? null : JSON.parse(String(raw)) as Record<string, string>
}

/** 写两行 `common_status`（编号照抄迁移脚本 `V20260926_120003`）。 */
export async function seedCommonStatus(db: DbConnection): Promise<void> {
  await db.query(
    `INSERT INTO system_dict_data (id, dict_type, label, value, deleted)
     VALUES ('8100000000000', 'common_status', '关闭', '0', 0),
            ('8100000000001', 'common_status', '开启', '1', 0)`,
  )
}
