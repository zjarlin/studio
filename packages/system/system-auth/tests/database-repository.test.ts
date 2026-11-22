import { describe, expect, test } from 'bun:test'
import { SYSTEM_ENTITIES } from '@zjarlin/entity-model/backend'
import type { DbConnection } from '@zjarlin/platform-db/backend'
import { sqljsDriver } from '@zjarlin/platform-db/drivers'
import { DatabaseAuthRepository } from '../backend/database-repository.ts'

/**
 * 生产认证仓储的菜单树用例。
 *
 * ## 为什么这个文件存在
 *
 * `DatabaseAuthRepository` 是**唯一**把 `system_menu` 行翻成
 * `get-permission-info.menus` 的实现，生产与「前后端不分离」的浏览器运行时都用它。
 * 在它之前只有 `FixtureAuthRepository` 被用例覆盖 —— 夹具的菜单是手写对象，
 * 根本不经过「行 → 树」这一段，所以下面这个缺陷一路潜到了浏览器里：
 *
 * 2026-11-22 本机空库实测：`030-iot-overview` 的「物联网概览」在库里是
 * `path = 'home'`、父级 `/iot`，而 `menuNodeOf()` 里有一层 `normalizeRootPath()`
 * 给相对路径补了前导斜杠，返回成 `/home`。前端 `resolvePath(parentPath, path)`
 * 见到绝对地址就不再拼父级，于是 `/iot/home` 变成 `/home`，与根级
 * `scada/home/index` 的 `/home` 撞车，`ui/src/router.ts` 判
 * 「多个菜单使用同一路径，已停用该地址」，首页在两侧都不挂载、登录后落到个人中心。
 *
 * 生产实例同接口返回的是 `market` / `screen` / `symbols` 这类**相对路径**
 * （父级 `/extensions`、`/scada`），Kotlin 基准
 * （`SystemAuthenticationServiceImpl.findRouteMenus`）也没有这层改写 ——
 * 补斜杠是 TS 侧自己长出来的偏差。本文件把这个契约钉死：
 * **行里怎么存，树里就怎么给**，只有 `trim`，不加不减。
 *
 * 三张表的最小列集合照 `system_menu` 的读侧投影准备，不建用不到的列：
 * 一旦有人让仓储 `SELECT *`，这里会以 `no such column` 立刻炸掉。
 */
const SCHEMA = `
CREATE TABLE system_menu (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  creator INTEGER, updater INTEGER, name TEXT NOT NULL, permission TEXT,
  type INTEGER NOT NULL, sort INTEGER NOT NULL, parent_id INTEGER, path TEXT,
  icon TEXT, component TEXT, component_name TEXT, status INTEGER NOT NULL,
  visible INTEGER, keep_alive INTEGER, always_show INTEGER
);
CREATE TABLE system_role (
  create_time TEXT NOT NULL, update_time TEXT, id INTEGER PRIMARY KEY,
  updater INTEGER, creator INTEGER, code TEXT NOT NULL, sort INTEGER,
  name TEXT, tenant_id INTEGER, remark TEXT, status INTEGER NOT NULL,
  type INTEGER, data_scope INTEGER, data_scope_dept_ids TEXT
);
CREATE TABLE system_users (
  create_time TEXT NOT NULL, update_time TEXT, id INTEGER PRIMARY KEY,
  updater INTEGER, creator INTEGER, tenant_id INTEGER, remark TEXT,
  status INTEGER NOT NULL, username TEXT NOT NULL, password TEXT,
  nickname TEXT, dept_id INTEGER, email TEXT, mobile TEXT, sex TEXT,
  avatar TEXT, login_ip TEXT, login_date TEXT, current_area_id INTEGER,
  detail_address TEXT, entry_date TEXT, id_card TEXT, nation TEXT,
  native_place TEXT, realname TEXT, work_no TEXT, user_type INTEGER
);
CREATE TABLE system_dept (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  creator INTEGER, updater INTEGER, name TEXT, sort INTEGER, parent_id INTEGER
);
CREATE TABLE system_post (
  id INTEGER PRIMARY KEY, create_time TEXT NOT NULL, update_time TEXT,
  creator INTEGER, updater INTEGER, code TEXT, name TEXT, sort INTEGER, status INTEGER
);
CREATE TABLE system_user_role (user_id INTEGER NOT NULL, role_id INTEGER NOT NULL, PRIMARY KEY (user_id, role_id));
CREATE TABLE system_user_dept (user_id INTEGER NOT NULL, dept_id INTEGER NOT NULL, PRIMARY KEY (user_id, dept_id));
CREATE TABLE system_user_post (user_id INTEGER NOT NULL, post_id INTEGER NOT NULL, PRIMARY KEY (user_id, post_id));
CREATE TABLE role_menu_mapping (role_id INTEGER NOT NULL, menu_id INTEGER NOT NULL, PRIMARY KEY (role_id, menu_id));
`

/** 内存 sql.js 连接：建最小 schema、注册实体元数据、写入一棵两层菜单。 */
async function openRepository(): Promise<{ db: DbConnection; repository: DatabaseAuthRepository }> {
  const db = await sqljsDriver.connect({
    host: '127.0.0.1',
    port: 5432,
    database: '',
    user: '',
    password: '',
    logging: false,
    connectTimeoutMillis: 10_000,
  })
  // 逐条执行：`db.query()` 走 `SqljsQueryRunner`，底层 sql.js 的 `prepare()`
  // 只执行串里第一条语句，其余静默丢弃（`platform-db` 已踩过这个坑）。
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) await db.query(trimmed)
  }
  await db.setEntities([...SYSTEM_ENTITIES])

  const insertMenu = async (row: {
    id: number
    parentId: number | null
    path: string
    name: string
    type: number
    component: string | null
  }): Promise<void> => {
    await db.query(
      `INSERT INTO system_menu
        (id, create_time, name, type, sort, parent_id, path, component, status, visible)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [row.id, '2026-01-01 00:00:00', row.name, row.type, 1, row.parentId, row.path, row.component, 1, 1],
    )
  }
  // 根级首页：绝对路径。
  await insertMenu({ id: 10, parentId: null, path: '/home', name: '首页', type: 2, component: 'scada/home/index' })
  // 「物联网」目录 + 它下面的概览页：页面路径是**相对父级**的一段。
  await insertMenu({ id: 20, parentId: null, path: '/iot', name: '物联网', type: 1, component: null })
  await insertMenu({ id: 21, parentId: 20, path: 'home', name: '物联网概览', type: 2, component: 'iot/home/index' })
  // 「系统管理」目录 + 一个相对路径页面，用来验证不止首页那一条。
  await insertMenu({ id: 30, parentId: null, path: '/system', name: '系统管理', type: 1, component: null })
  await insertMenu({ id: 31, parentId: 30, path: 'user', name: '用户管理', type: 2, component: 'system/user/index' })

  await db.query(
    `INSERT INTO system_users (create_time, update_time, id, tenant_id, status, username, nickname, user_type)
     VALUES ('2026-01-01 00:00:00', NULL, 1, 2002, 1, 'admin', '管理员', 2)`,
  )
  await db.query(
    `INSERT INTO system_role (create_time, update_time, id, code, name, status, tenant_id)
     VALUES ('2026-01-01 00:00:00', NULL, 1, 'super_admin', '超级管理员', 1, 2002)`,
  )
  await db.query('INSERT INTO system_user_role (user_id, role_id) VALUES (1, 1)')

  return { db, repository: new DatabaseAuthRepository(db, 2002) }
}

/**
 * 把树摊平成 `id → path`，同时按前端 `resolvePath` 的规则算出最终地址。
 *
 * 复刻的是 `@ui-kit/features/navigation/catalog.mjs` 与 `ui/src/router.ts`
 * 里同一段逻辑：**绝对路径原样用，相对路径拼父级**。这份复刻是刻意的 ——
 * 断言必须落在「前端最终会得到哪个 URL」上，而不是「树里那个字符串」上，
 * 否则补斜杠那类改写仍然会让用例变绿。
 */
function resolveRoutes(
  nodes: readonly { id: string; path: string; type?: number; children?: readonly unknown[] }[],
): Map<string, string> {
  const resolved = new Map<string, string>()
  const walk = (
    items: readonly { id: string; path: string; type?: number; children?: readonly unknown[] }[],
    parentPath: string,
  ): void => {
    for (const node of items) {
      const path = node.path.startsWith('/') ? node.path : `${parentPath}/${node.path}`.replace(/\/{2,}/g, '/')
      if (node.type === 2) resolved.set(node.id, path)
      walk((node.children ?? []) as readonly { id: string; path: string; type?: number; children?: readonly unknown[] }[], path)
    }
  }
  walk(nodes, '')
  return resolved
}

describe('生产认证仓储的菜单树', () => {
  test('子级路径原样返回相对片段：补前导斜杠会让它越过父级去撞根级同名地址', async () => {
    const { db, repository } = await openRepository()
    try {
      const user = await repository.findById(1)
      expect(user).not.toBeNull()
      const menus = user?.menus ?? []

      // ① 树里给的是**库里那一份**：`'home'` / `'user'`，不是 `'/home'` / `'/user'`。
      const iot = menus.find((node) => node.id === '20')
      expect(iot?.path).toBe('/iot')
      expect(iot?.children?.[0]?.path).toBe('home')
      const system = menus.find((node) => node.id === '30')
      expect(system?.children?.[0]?.path).toBe('user')

      // ② 按前端规则拼出来的最终地址各归各位：`/iot/home` 不侵占 `/home`。
      const routes = resolveRoutes(menus)
      expect(routes.get('10')).toBe('/home')
      expect(routes.get('21')).toBe('/iot/home')
      expect(routes.get('31')).toBe('/system/user')

      // ③ 没有两个页抢同一地址 —— 这一条才是浏览器里「已停用该地址」的判据。
      const collisions = [...routes.values()].filter(
        (path, index, all) => all.indexOf(path) !== index,
      )
      expect(collisions).toEqual([])

      // ④ 顶层绝对路径不被改写（防止把 trim 削成「一律去掉前导斜杠」）。
      expect(menus.find((node) => node.id === '10')?.path).toBe('/home')
    } finally {
      await db.query('SELECT 1')
      await db.close()
    }
  })

  test('路径两端的空白被 trim，但相对语义保留：库里写成 " home " 仍拼回父级', async () => {
    const { db, repository } = await openRepository()
    try {
      await db.query(`UPDATE system_menu SET path = ' home ' WHERE id = 21`)
      const user = await repository.findById(1)
      const menus = user?.menus ?? []
      const iot = menus.find((node) => node.id === '20')
      expect(iot?.children?.[0]?.path).toBe('home')
      expect(resolveRoutes(menus).get('21')).toBe('/iot/home')
    } finally {
      await db.close()
    }
  })
})
