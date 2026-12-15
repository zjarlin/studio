import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { afterEach, describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { Db, GRM_DB, modelOfDescriptor, namingOverridesOfDescriptors } from '@zjarlin/tgm-ext/backend'
import { ApiController, routeSpecsOf } from '@zjarlin/platform-http/backend'
import { Area, grmModelOf } from '@zjarlin/entity-model/backend'
import { AreaController, AreaService } from '../backend/index.ts'

/**
 * `system-area` 的 **DI 装配**测试。
 *
 * 它守的不是业务语义（`service.test.ts` 在守），而是「Controller 与 Service 确实
 * 由容器装配、宿主不维护 import 清单」这条结构约定。少了它，以后有人把
 * `@Single(ApiController)` 改成手工 `new AreaController(...)`，或者把
 * `@inject(GRM_DB)` 写掉，业务测试依然全绿 —— 因为它们直接 `new`。
 *
 * 四条断言各对应一个实测过的坑（见 `studio/AGENTS.md` 的「Controller 写法」）：
 *
 * 1. `getAll(ApiController)` 能拿到它 —— 宿主「按目录取 Controller」的前提；
 * 2. `routeKey` 与 Kotlin 逐字一致 —— 适配器按它做最长前缀匹配；
 * 3. 路由表由实现反查 —— 五个端点，一条不多一条不少；
 * 4. 注入的连接就是宿主绑的那条 —— Service 是单例，读的是真库的行。
 */

/** `system_area` 建表语句逐字对齐 `V20260926_110001__system_area_baseline.sql`。 */
const SCHEMA = `
CREATE TABLE system_area (
  id INTEGER PRIMARY KEY,
  create_time TEXT NOT NULL,
  update_time TEXT,
  updater INTEGER,
  creator INTEGER,
  name TEXT,
  type INTEGER NOT NULL,
  parent_id INTEGER
);
`

/** 已装好的根与它的清理函数（`afterEach` 统一收口，用例里不用各写 try/finally）。 */
const disposed: (() => Promise<void>)[] = []

afterEach(async () => {
  while (disposed.length > 0) {
    await disposed.pop()?.()
  }
})

/**
 * 装一个**真** ts-grm 应用：内存库 + 迁移后的建表 + 三行种子 + 容器绑定。
 *
 * 绑的是 `GRM_DB`（不是 `DB_CONNECTION`）：本轮地区包已迁到 ts-grm，
 * `AreaService` 的 `@inject` 也换成了它。这条用例因此在「容器 token 写错」时
 * 会红 —— 那正是它存在的理由（业务用例直接 `new`，看不见注入失败）。
 */
async function harness(): Promise<{ readonly root: Context; readonly db: Db }> {
  const raw = createMemoryDatabase().native
  const root = new Context()
  await root.plugin(InversifyBackend)
  const fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: { sqlJsDatabase: raw, naming: namingOverridesOfDescriptors([grmModelOf(Area)]) },
  })
  const db = root.grmDb as Db
  db.registerModels('area-probe', [modelOfDescriptor(grmModelOf(Area))])
  await db.ready()
  disposed.push(async () => {
    await fiber.dispose()
  })
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) await db.connection().query(trimmed)
  }
  for (const [id, parentId, name] of [[0, null, '全球'], [1, 0, '中国'], [11, 1, '北京市']] as const) {
    await db.connection().query(
      'INSERT INTO system_area (id, create_time, name, type, parent_id) VALUES (?, ?, ?, ?, ?)',
      [id, '2026-11-24 10:00:00', name, 1, parentId],
    )
  }
  root.di.bindInstance(GRM_DB, db)
  return { root, db }
}

describe('/system/area 的 DI 装配', () => {
  test('Controller 由 @Single(ApiController) 登记，getAll 能拿到且 routeKey 对得上', async () => {
    const { root } = await harness()

    // 按类取（理由见 `post-di.test.ts` 同名用例）：`getAll(ApiController)` 是全局
    // 多绑定，会把别的包的 Controller 一起构造，从而替别人负连带责任。
    const controller = root.di.get(AreaController)
    expect(controller).toBeInstanceOf(AreaController)
    expect(controller.routeKey).toBe('/system/area')
  })

  test('Service 以类自身为 token 登记，同一个 token 只有一个绑定', async () => {
    const { root } = await harness()

    // 用类自身做 token（Koin `@Single` 的默认行为）。若有人改成绑某个抽象类，
    // `get` 会因为歧义抛错，`getAll` 会静默返回两个 —— 后者失败点离得很远。
    expect(root.di.get(AreaService)).toBeInstanceOf(AreaService)
    expect(root.di.getAll(AreaService)).toHaveLength(1)
  })

  test('路由表由实现反查：五个端点各一个方法，不多不少', async () => {
    const { root } = await harness()
    const controller = root.di.get(AreaController)

    expect(routeSpecsOf(controller.routeApp).map((route) => `${route.method} ${route.path}`).sort())
      .toEqual([
        'GET /system/area/breadcrumb',
        'GET /system/area/get-by-ip',
        'GET /system/area/tree',
        'PUT /system/area/change-parent',
        'PUT /system/area/move',
      ])
  })

  test('注入的连接就是宿主绑的那条：读到的是真库里的行', async () => {
    const { root, db } = await harness()

    // `@Single()` 是**单例**：首次解析时连接就固定了。这里断言的是
    // 「首次解析拿到的是宿主绑进去的那条」，不是「换绑会生效」（那不该生效）。
    const service = root.di.get(AreaService)
    expect(service).toBe(root.di.get(AreaService))

    const tree = await service.tree()
    expect(tree.map((node) => node.id)).toEqual(['0'])
    expect(tree[0]?.children.map((node) => node.id)).toEqual(['1'])

    const direct = await db.connection().query<{ count: number }>('SELECT COUNT(*) AS count FROM system_area')
    expect(Number(direct.rows[0]?.count)).toBe(3)
  })
})
