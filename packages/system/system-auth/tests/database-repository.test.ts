import { afterEach, describe, expect, test } from 'bun:test'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { DatabaseAuthRepository } from '../backend/database-repository.ts'
import {
  type AuthDatabase,
  openAuthPostgres,
  openAuthSqlite,
  query,
} from './support/database.ts'

/**
 * 生产认证仓储的菜单树用例。
 *
 * ## 为什么这个文件存在
 *
 * `DatabaseAuthRepository` 是**唯一**把 `system_menu` 行翻成
 * `get-permission-info.menus` 的实现，生产与全部契约测试都用它。
 * 在它之前只有 `FixtureAuthRepository` 被用例覆盖 —— 夹具的菜单是手写对象，
 * 根本不经过「行 → 树」这一段，所以下面这个缺陷一路潜到了浏览器里：
 *
 * 2026-11-22 本机空库实测：`030-iot-overview` 的「物联网概览」在库里是
 * `path = 'home'`、父级 `/iot`，而 `menuNodeOf()` 里曾有一层 `normalizeRootPath()`
 * 给相对路径补了前导斜杠，返回成 `/home`。前端 `resolvePath(parentPath, path)`
 * 见到绝对地址就不再拼父级，于是 `/iot/home` 变成 `/home`，与根级
 * `scada/home/index` 的 `/home` 撞车，`ui/src/host/routing/index.ts` 判
 * 「多个菜单使用同一路径，已停用该地址」，首页在两侧都不挂载、登录后落到个人中心。
 *
 * 生产实例同接口返回的是 `market` / `screen` / `symbols` 这类**相对路径**
 * （父级 `/extensions`、`/scada`），Kotlin 基准
 * （`SystemAuthenticationServiceImpl.findRouteMenus`）也没有这层改写 ——
 * 补斜杠是 TS 侧自己长出来的偏差。本文件把这个契约钉死：
 * **行里怎么存，树里就怎么给**，只有 `trim`，不加不减。
 *
 * 2026-12-04 迁到 ts-grm 时额外补了一条：行的键从**列名**（`row.parent_id`）
 * 换成**模型属性名**（`row.parentId`）。漏改不会报错，会在两种方言上静默取到
 * `undefined`，然后把每一行都当根节点 —— 所以下面既断言相对路径，也断言父子关系。
 */

const opened: AuthDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

/**
 * 内存库 + 一棵两层菜单 + 一条 `system_user_role` 边。
 *
 * 用户是 `super_admin`，所以 `menusOf()` 走「全表候选 + 全部启用行的权限码」那支 ——
 * 这与 `system_user_role` 存在与否无关，也正是要验的第一条路径。
 */
async function openRepository(
  database?: AuthDatabase,
): Promise<{ repository: DatabaseAuthRepository; database: AuthDatabase }> {
  const opened0 = database ?? await openAuthSqlite()
  const { db } = opened0
  opened.push(opened0)

  const insertMenu = async (row: {
    id: number
    parentId: number | null
    path: string
    name: string
    type: number
    component: string | null
  }): Promise<void> => {
    await query(
      db,
      `INSERT INTO system_menu
        (id, create_time, name, type, sort, parent_id, path, component, visible)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [row.id, '2026-01-01 00:00:00', row.name, row.type, 1, row.parentId, row.path, row.component, 1],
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

  await query(
    db,
    `INSERT INTO system_users (create_time, update_time, id, tenant_id, status, username, nickname, user_type)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ['2026-01-01 00:00:00', null, 1, '2002', 1, 'admin', '管理员', 2],
  )
  await query(
    db,
    `INSERT INTO system_role (create_time, update_time, id, code, name, status, tenant_id, sort)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ['2026-01-01 00:00:00', null, 1, 'super_admin', '超级管理员', 1, '2002', 1],
  )
  await query(db, 'INSERT INTO system_user_role (user_id, role_id) VALUES (?, ?)', [1, 1])

  return { repository: new DatabaseAuthRepository(db, '2002'), database: opened0 }
}

/**
 * 把树摊平成 `id → path`，同时按前端 `resolvePath` 的规则算出最终地址。
 *
 * 复刻的是 `@zjarlin/navigation/catalog.mjs` 与 `ui/src/host/routing/index.ts`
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

/**
 * 双方言同跑的四个用例。
 *
 * 每个用例只依赖「夹具给了什么行」，所以写成 `(database) => Promise<void>`，
 * 由 sql.js 与 PostgreSQL 两组各调一次。方言差异不是本文件的重点
 * （`tgm-ext` 的 `tests/*.test.ts` 在守），但 `system-auth` 的读路径有**两处**
 * 与方言真相关：
 *
 * 1. `bigint` 投影：`id` / `parent_id` / `role_id` 都是 19 位编号，描述符声明成
 *    `bigint` 的属性被 `cast(… as text)`，两种方言都必须给出精确十进制字符串；
 * 2. 真库类型：`system_users.id` 在 PG 上是 `BIGINT`、在 sql.js 上是 `INTEGER`，
 *    而 `requiredInteger()` 要两种都接住。
 *
 * 这两条只在真库上才会露出来，所以 PostgreSQL 那组不能省。
 */
const CASES: readonly { readonly name: string; readonly run: (database: AuthDatabase) => Promise<void> }[] = [
  {
    name: '子级路径原样返回相对片段：补前导斜杠会让它越过父级去撞根级同名地址',
    async run(database) {
      const { repository } = await openRepository(database)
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
    },
  },
  {
    name: '路径两端的空白被 trim，但相对语义保留：库里写成 " home " 仍拼回父级',
    async run(database) {
      const { repository, database: opened0 } = await openRepository(database)
      await query(opened0.db, `UPDATE system_menu SET path = ' home ' WHERE id = ?`, [21])
      const user = await repository.findById(1)
      const menus = user?.menus ?? []
      const iot = menus.find((node) => node.id === '20')
      expect(iot?.children?.[0]?.path).toBe('home')
      expect(resolveRoutes(menus).get('21')).toBe('/iot/home')
    },
  },
  {
    /**
     * 行的**父子关系**要真的接上。
     *
     * 这一条钉的是「属性名 vs 列名」那次搬迁：`hasEnabledAncestors()` 与
     * `buildMenuTree()` 都按 `row.parentId` 取父级，写成 `row.parent_id` 拿到
     * `undefined`，于是四行全是根节点 —— 路径那几条断言仍然会绿，因为叶子自己
     * 带着 `path`，但 `children` 会全空、`resolveRoutes` 的结果也会全变成
     * `/home` 之类。所以这里直接数层级，不绕路径。
     */
    name: '父子关系来自 parentId 属性：四行不是平铺的四个根',
    async run(database) {
      const { repository } = await openRepository(database)
      const menus = await repository.findById(1).then((user) => user?.menus ?? [])
      expect(menus.map((node) => node.id).sort()).toEqual(['10', '20', '30'])
      expect(menus.find((node) => node.id === '20')?.children?.map((node) => node.id)).toEqual(['21'])
      expect(menus.find((node) => node.id === '30')?.children?.map((node) => node.id)).toEqual(['31'])
      // 根节点的父级在线格式上是字符串 `'0'`（旧管理端协议）。
      expect(menus.every((node) => node.parentId === '0')).toBe(true)
    },
  },
  {
    /**
     * 角色 / 岗位 / 部门都按**边表顺序**装配。
     *
     * 换端口之后关联不再走 JOIN：`where id in (…)` 的行序是自由的，所以仓储先按
     * `sort, id` 排、再按边表给出的 id 顺序重排。`deptIds[0]` 是前端的「主部门」，
     * 顺序错会静默改成另一个部门。
     */
    name: '角色 / 岗位 / 部门按边表顺序装配：deptIds[0] 是主部门',
    async run(database) {
      const { repository, database: opened0 } = await openRepository(database)
      const { db } = opened0
      // 故意把 sort 与「边表插入顺序」做成相反的：若实现只按 sort 排，断言会红。
      await query(db, `INSERT INTO system_dept (id, create_time, name, sort, status, leaf_flag) VALUES (?, ?, ?, ?, ?, ?)`,
        [2, '2026-01-01 00:00:00', '生产部', 9, 1, 1])
      await query(db, `INSERT INTO system_dept (id, create_time, name, sort, status, leaf_flag) VALUES (?, ?, ?, ?, ?, ?)`,
        [3, '2026-01-01 00:00:00', '技术部', 1, 1, 1])
      await query(db, `INSERT INTO system_post (id, create_time, code, name, sort, status) VALUES (?, ?, ?, ?, ?, ?)`,
        [5, '2026-01-01 00:00:00', 'ceo', '董事长', 1, 1])
      // 先挂 2（sort 9），再挂 3（sort 1）：边表顺序 = [2, 3]。
      await query(db, 'INSERT INTO system_user_dept (user_id, dept_id) VALUES (?, ?)', [1, 2])
      await query(db, 'INSERT INTO system_user_dept (user_id, dept_id) VALUES (?, ?)', [1, 3])
      await query(db, 'INSERT INTO system_user_post (user_id, post_id) VALUES (?, ?)', [1, 5])

      const user = await repository.findById(1)
      expect(user?.deptIds).toEqual(['2', '3'])
      expect(user?.depts).toEqual(['生产部', '技术部'])
      expect(user?.posts?.map((post) => post.code)).toEqual(['ceo'])
    },
  },
]

describe('生产认证仓储的菜单树', () => {
  for (const item of CASES) {
    test(item.name, async () => {
      await item.run(await openAuthSqlite())
    })
  }
})

/**
 * PostgreSQL 组：由 `TS_PG_URL` 门控（本机 `docker run -e POSTGRES_USER=tst \
 * -p 127.0.0.1:55432:5432 postgres:15-alpine`）。
 *
 * 没给就整组 skip —— 不是失败。与 `system-foundation` 的 `pgSuite` 同一写法：
 * 本地默认跑 sql.js（快、零依赖），CI / 182 上给连接串跑双方言。
 */
const pgUrl = process.env.TS_PG_URL
const pgSuite = pgUrl === undefined ? describe.skip : describe

pgSuite('生产认证仓储的菜单树（PostgreSQL）', () => {
  for (const item of CASES) {
    test(item.name, async () => {
      await item.run(await openAuthPostgres(pgUrl as string, postgresDriver))
    })
  }
})
