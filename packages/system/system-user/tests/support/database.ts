import type { DbConnection } from '@zjarlin/platform-db/backend'
import { sqljsDriver } from '@zjarlin/platform-db/drivers'
import { SYSTEM_ENTITIES } from '@zjarlin/entity-model/backend'

/**
 * 真 sql.js 连接上的三张表。
 *
 * 为什么不用「记录连接」：`MenuCatalogService` 的 SQL 里有 `INSERT ... ON CONFLICT`、
 * `INSERT ... SELECT ... NOT EXISTS`、`DELETE ... WHERE id = ? AND type = 2`
 * 这类**方言相关**语句，记录式假库只会把 SQL 文本抄一遍再断言它等于自己 ——
 * 真正的缺陷（列名写错、`excluded.` 与大写 `EXCLUDED.` 混用、占位符顺序错位）
 * 一个都拦不住。Kotlin 的 `MenuCatalogPersistenceTest` 也是建真库跑的。
 *
 * 建表语句与 `V1000.1108794012__model_jimmer_generated.sql` /
 * `V20260926_110008__system_user_baseline.sql` 的列集合逐字对齐：
 * SQLite 上与 Kotlin 测试用的 DDL 相同（`id BIGINT PRIMARY KEY, create_time TIMESTAMP NOT NULL, …`）。
 */
const SCHEMA = `
CREATE TABLE system_menu (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  creator INTEGER, updater INTEGER, name TEXT NOT NULL, permission TEXT,
  type INTEGER NOT NULL, sort INTEGER NOT NULL, parent_id INTEGER, path TEXT,
  icon TEXT, component TEXT, component_name TEXT, status INTEGER NOT NULL,
  visible INTEGER, keep_alive INTEGER, always_show INTEGER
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
`

/** 纯内存 sql.js 连接；不挂 `location`，不会落盘。 */
export async function openSqlite(): Promise<DbConnection> {
  const db = await sqljsDriver.connect({
    host: '127.0.0.1',
    port: 5432,
    database: '',
    user: '',
    password: '',
    logging: false,
    connectTimeoutMillis: 10_000,
  })
  // 必须逐条执行：`db.query()` 走 `SqljsQueryRunner`，底层 sql.js 的 `prepare()`
  // 只执行串里的第一条语句，其余静默丢弃（`platform-db` 的测试里已踩过）。
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) {
      await db.query(trimmed)
    }
  }
  // **实体元数据必须先于任何读注册**：读侧（`role-read` / `dept-read` / `menu-read`）
  // 走 `db.manager()` + `Repository`，没注册时报 `No metadata for "SystemRole"`。
  // 生产宿主在 `createApp()` 里做同一件事（`options.db.setEntities([...SYSTEM_ENTITIES])`）。
  await db.setEntities([...SYSTEM_ENTITIES])
  return db
}

/** 直接写一行菜单，避免用被测接口准备夹具。 */
export async function insertMenu(
  db: DbConnection,
  input: {
    readonly id: number
    readonly name: string
    readonly type?: number
    readonly sort?: number
    readonly parentId?: number | null
    readonly path?: string | null
    readonly component?: string | null
    /** 组件名；不传就是 `null`（JVM 序列化时该键整个不出现）。 */
    readonly componentName?: string | null
    readonly icon?: string | null
    readonly status?: number
    readonly visible?: boolean | null
    readonly permission?: string | null
    readonly keepAlive?: boolean | null
    readonly alwaysShow?: boolean | null
  },
): Promise<void> {
  await db.query(
    `INSERT INTO system_menu
      (id, create_time, name, type, sort, parent_id, path, component, component_name,
       icon, status, visible, permission, keep_alive, always_show)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.id,
      '2026-01-01 00:00:00',
      input.name,
      input.type ?? 2,
      input.sort ?? 1,
      input.parentId ?? null,
      input.path ?? null,
      input.component ?? null,
      input.componentName ?? null,
      input.icon ?? null,
      input.status ?? 1,
      input.visible === undefined ? null : Number(input.visible),
      input.permission ?? null,
      input.keepAlive === undefined ? null : Number(input.keepAlive),
      input.alwaysShow === undefined ? null : Number(input.alwaysShow),
    ],
  )
}

/** 读一行的关键列；返回 `null` 表示这一行不存在。 */
export async function readMenu(
  db: DbConnection,
  id: number,
): Promise<{
  readonly name: string
  readonly type: number
  readonly sort: number
  readonly parentId: number | null
  readonly path: string | null
  readonly component: string | null
  readonly componentName: string | null
  readonly status: number
  readonly visible: boolean
  readonly keepAlive: boolean
  readonly alwaysShow: boolean
  readonly permission: string | null
  readonly createTime: string
  readonly updateTime: string | null
} | null> {
  const result = await db.query<Record<string, unknown>>(
    `SELECT name, type, sort, parent_id, path, component, component_name, status,
      visible, keep_alive, always_show, permission, create_time, update_time
      FROM system_menu WHERE id = ?`,
    [id],
  )
  const row = result.rows[0]
  if (row === undefined) return null
  return {
    name: String(row.name),
    type: Number(row.type),
    sort: Number(row.sort),
    parentId: row.parent_id === null || row.parent_id === undefined ? null : Number(row.parent_id),
    path: row.path === null || row.path === undefined ? null : String(row.path),
    component: row.component === null || row.component === undefined ? null : String(row.component),
    componentName: row.component_name === null || row.component_name === undefined
      ? null
      : String(row.component_name),
    status: Number(row.status),
    // sql.js 把 BOOLEAN 存成整数，读回也是整数（已实测），这里统一成布尔。
    visible: Number(row.visible) !== 0,
    keepAlive: Number(row.keep_alive) !== 0,
    alwaysShow: Number(row.always_show) !== 0,
    permission: row.permission === null || row.permission === undefined ? null : String(row.permission),
    createTime: String(row.create_time),
    updateTime: row.update_time === null || row.update_time === undefined ? null : String(row.update_time),
  }
}

/**
 * 菜单表行数；`where` 可选，用于「某类菜单还剩几条」这类断言。
 *
 * `where` 是**测试自写的 SQL 片段**，不是用户输入：只接受字面量条件，
 * 不接参数绑定。需要绑定时直接在用例里写 `db.query`，不要把它扩成半个查询构造器。
 */
export async function countMenus(db: DbConnection, where?: string): Promise<number> {
  const suffix = where === undefined ? '' : ` WHERE ${where}`
  const result = await db.query<{ total: number | string }>(
    `SELECT COUNT(*) AS total FROM system_menu${suffix}`,
  )
  return Number(result.rows[0]?.total ?? 0)
}

/** 元数据表 `(id, menu_id, active)`，按 `menu_id` 排序。 */
export async function readMetadata(
  db: DbConnection,
): Promise<readonly { readonly id: string; readonly menuId: number; readonly active: boolean }[]> {
  const result = await db.query<Record<string, unknown>>(
    'SELECT id, menu_id, active FROM system_menu_metadata ORDER BY menu_id',
  )
  return result.rows.map((row) => ({
    id: String(row.id),
    menuId: Number(row.menu_id),
    active: Number(row.active) !== 0,
  }))
}

/** 元数据行的某个 JSON 列（`defaults` / `overrides` / `applied`）。 */
export async function readMetadataValues(
  db: DbConnection,
  menuId: number,
  column: 'defaults' | 'overrides' | 'applied',
): Promise<Readonly<Record<string, string>>> {
  const result = await db.query<Record<string, unknown>>(
    `SELECT ${column} AS value FROM system_menu_metadata WHERE menu_id = ?`,
    [menuId],
  )
  const raw = result.rows[0]?.value
  return raw === undefined || raw === null ? {} : JSON.parse(String(raw)) as Record<string, string>
}

/** 角色授权对，按 `(role_id, menu_id)` 排序。 */
export async function readRoleMappings(
  db: DbConnection,
): Promise<readonly { readonly roleId: number; readonly menuId: number }[]> {
  const result = await db.query<Record<string, unknown>>(
    'SELECT role_id, menu_id FROM role_menu_mapping ORDER BY role_id, menu_id',
  )
  return result.rows.map((row) => ({ roleId: Number(row.role_id), menuId: Number(row.menu_id) }))
}
