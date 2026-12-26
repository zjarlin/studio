import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { afterEach, describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { Db, GRM_DB, modelOfDescriptor, namingOverridesOfDescriptors } from '@zjarlin/tgm-ext/backend'
import { ApiController } from '@zjarlin/platform-http/backend'
import { principal } from '@zjarlin/platform-http-contract/shared'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { SqlWorkbenchController } from '../backend/index.ts'
import { SqlWorkbenchService } from '../backend/service/sql-workbench-service.ts'

/**
 * `/system/dbx` 的 **DI 装配**测试。
 *
 * 它守的不是执行语义（`execute.test.ts` / `statement.test.ts` 在守），而是
 * 「Controller 与 Service 真的由容器装配」这条结构约定 —— 少了它，以后有人把
 * `@Single(ApiController)` 改回手工 `new`、或把 `@inject(GRM_DB)` 写掉，
 * 业务测试照样全绿（它们直接 `new`），而线上症状是**端点静默 404**。
 *
 * 四条断言各对应一个实测过的坑（见 `system-area/tests/controller-di.test.ts` 与
 * `studio/AGENTS.md` 的「Controller 写法」）：
 *
 * 1. `getAll(ApiController)` 能拿到它 —— 宿主「按目录取 Controller」的前提；
 * 2. `routeKey` 与 `shared/api.ts` 里的 `ROUTE_KEY` 逐字一致（拼错 = 所有请求 404）；
 * 3. 路由表由实现反查 —— 四条端点，一条不多一条不少；
 * 4. 注入的连接就是宿主绑的那条 —— 左树列出来的是真库里的表。
 *
 * ## 为什么这里也钉「权限快照」
 *
 * `health()` 是页面唯一的能力来源：它说没有 `read`，页面就不显示「执行」。
 * 而这个判据错在**太严**那一侧时，症状是超管打开页面看到「没有权限」——
 * 会被当成配置问题查半天（实测：登录快照给的是字面量 `*:*`，不是模式串）。
 */

const disposed: (() => Promise<void>)[] = []

afterEach(async () => {
  while (disposed.length > 0) await disposed.pop()?.()
})

/** 装一个真 ts-grm 应用：内存库 + 两张表 + 一行种子 + 容器绑定。 */
async function harness(): Promise<{ readonly root: Context; readonly db: Db }> {
  const root = new Context()
  await root.plugin(InversifyBackend)
  const fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: { sqlJsDatabase: createMemoryDatabase().native, naming: namingOverridesOfDescriptors([]) },
  })
  const db = root.grmDb as Db
  db.registerModels('dbx-probe', [])
  await db.ready()
  disposed.push(async () => { await fiber.dispose() })
  await db.connection().query('create table widget (id integer primary key, label text)')
  await db.connection().query("insert into widget (label) values ('a')")
  root.di.bindInstance(GRM_DB, db)
  return { root, db }
}

/** 超管的真实快照形状（`permissions: ['*:*']` + `roles: ['super_admin']`）。 */
const adminContext: HttpContext = {
  principal: principal({ userId: 1, permissions: ['*:*'], roles: ['super_admin'], tenantId: '2002' }),
}

describe('/system/dbx 的 DI 装配', () => {
  test('Controller 由 @Single(ApiController) 登记，按类取得到且 routeKey 对得上', async () => {
    const { root } = await harness()

    // 按类取（理由见 `system-post/tests/post-di.test.ts` 同名用例）。
    const controller = root.di.get(SqlWorkbenchController)
    expect(controller).toBeInstanceOf(SqlWorkbenchController)
    // 与 `shared/api.ts` 的 `ROUTE_KEY` 必须逐字一致：两处各写一次是有意的
    // （前端不该 import 后端源码），而拼错的症状是所有请求 404。
    expect(controller.routeKey).toBe('/system/dbx')
  })

  test('Service 以类自身为 token 登记，同一个 token 只有一个绑定', async () => {
    const { root } = await harness()
    expect(root.di.get(SqlWorkbenchService)).toBeInstanceOf(SqlWorkbenchService)
    expect(root.di.getAll(SqlWorkbenchService)).toHaveLength(1)
  })

  test('路由表由实现反查：四条端点，不多不少', async () => {
    const { root } = await harness()
    const controller = root.di.get(SqlWorkbenchController)
    expect(controller.routeApp.routes.map((route) => `${route.method} ${route.path}`).sort())
      .toEqual([
        'GET /system/dbx/health',
        'GET /system/dbx/tables',
        'GET /system/dbx/tables/:table/columns',
        'POST /system/dbx/query',
      ])
  })

  test('注入的连接就是宿主绑的那条：左树列出来的是真库里的表', async () => {
    const { root, db } = await harness()
    const service = root.di.get(SqlWorkbenchService)
    // `@Single()` 是单例：首次解析拿到的必须是宿主绑进去的那条。
    expect(service).toBe(root.di.get(SqlWorkbenchService))

    const tables = await service.tables(adminContext)
    expect(tables.map((entry) => entry.table)).toEqual(['widget'])
    expect(tables[0]?.primaryKey).toBe('id')

    const columns = await service.columns(adminContext, 'widget')
    expect(columns.map((entry) => entry.name)).toEqual(['id', 'label'])
    expect(columns[0]?.primaryKey).toBe(true)
    expect(columns[1]?.nullable).toBe(true)

    // 直连读一遍：证明上面那些确实是这条连接上的数据，而不是某个缓存。
    const direct = await db.connection().query<{ count: number }>('select count(*) as count from widget')
    expect(Number(direct.rows[0]?.count)).toBe(1)
  })

  test('health 不要求 read 权限，超管快照拿到三个层级', async () => {
    const { root } = await harness()
    const service = root.di.get(SqlWorkbenchService)

    const admin = await service.health(adminContext)
    expect(admin.allows).toEqual(['read', 'meta', 'write', 'ddl'])
    expect(admin.dialect).toBe('sqlite')

    // 没有任何权限：health 仍然回（页面据它显示「没有访问权限」而不是弹 403），
    // 但表清单与执行都拒绝。
    const nobody: HttpContext = { principal: principal({ userId: 2, permissions: [], roles: [] }) }
    const snapshot = await service.health(nobody)
    expect(snapshot.allows).toEqual([])
    await expect(service.tables(nobody)).rejects.toThrow('没有 SQL 工作台的访问权限')
    await expect(service.query(nobody, { sql: 'select 1' })).rejects.toThrow('没有 SQL 工作台的访问权限')
  })
})
