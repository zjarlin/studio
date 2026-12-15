import { afterEach, describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { FoundationService, FoundationWriteService, configHttpPlugin, dictDataHttpPlugin, dictTypeHttpPlugin } from '../backend/index.ts'
import {
  type FoundationDatabase,
  insertDictData,
  openFoundationSqlite,
} from './support/database.ts'

/**
 * `system-foundation` 的 **DI 装配**测试。
 *
 * 守的不是业务语义（`service.test.ts` 在守），而是「`FoundationService` 确实由容器装配、
 * 注入的连接就是宿主绑进去的那一条」。缺了这一份，把 `@Single()` 或 `@inject(GRM_DB)`
 * 写掉、或者宿主退回 `new FoundationService(options.db)` 手工拼装，其余用例依然全绿 ——
 * 它们都直接 `new FoundationService(db)`，根本不走容器。
 *
 * 为什么这一份在 `system-post` 之外还要有：`system-post` 的 Controller 是
 * `@Single(ApiController)`（有基类可 `getAll`），而本包**没有 Controller** ——
 * 三条路由由宿主直接把 `FoundationApi` 交给 `dictDataHttpPlugin(foundation)` 等三个
 * 装配函数。所以这里断言的是「以类自身为 token 的 `@Single`」，并顺带钉住
 * 「三个 `routeApp` 收的是同一个容器实例」。
 */

const opened: FoundationDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

async function harness(): Promise<{ readonly root: Context; readonly db: Db }> {
  const database = await openFoundationSqlite()
  opened.push(database)
  const root = new Context()
  await root.plugin(InversifyBackend)
  root.di.bindInstance(GRM_DB, database.db)
  return { root, db: database.db }
}

describe('/system/foundation 的 DI 装配', () => {
  test('FoundationService / FoundationWriteService 都以类自身为 token 登记，且是单例', async () => {
    const { root } = await harness()

    const service = root.di.get(FoundationService)
    expect(service).toBeInstanceOf(FoundationService)
    // 两次解析是同一个对象（与 Koin `single` 一致）。
    expect(root.di.get(FoundationService)).toBe(service)
    // 同一个 token 只应有一个绑定；多于一个说明有人又绑了一次。
    expect(root.di.getAll(FoundationService)).toHaveLength(1)

    // 写侧是**另一个**类：它要 `transaction` / `updatesIn` / `deletesIn` 那几把刀，
    // 与读侧的 `queries` 不是同一份表面。合并成一个类会让读侧也拿到写端口。
    const write = root.di.get(FoundationWriteService)
    expect(write).toBeInstanceOf(FoundationWriteService)
    expect(root.di.get(FoundationWriteService)).toBe(write)
    expect(root.di.getAll(FoundationWriteService)).toHaveLength(1)
  })

  test('注入的连接就是宿主绑的那条：读到的是真库里的行', async () => {
    const { root, db } = await harness()
    await insertDictData(db, {
      id: 29, dictType: 'system_menu_type', label: '目录', value: '1', sort: 1,
    })

    const rows = await root.di.get(FoundationService).dictDataSimpleList()
    expect(rows.map((row) => row.id)).toEqual(['29'])
    expect(rows[0]?.label).toBe('目录')
  })

  test('三条路由装配函数收同一个实例：改一条连接，三个模块一起变', async () => {
    const { root, db } = await harness()
    await insertDictData(db, {
      id: 11, dictType: 'system_menu_type', label: '菜单', value: '1', sort: 1,
    })
    const foundation = root.di.get(FoundationService)
    const write = root.di.get(FoundationWriteService)

    // 三个 `routeApp` 的 routeKey 与 Kotlin `Controller.routeKey` 逐字一致 ——
    // 适配器按最长前缀分发，`/system/dict-data` 与 `/system/dict-type` 共享
    // `/system/dict` 前缀，是最容易错位的一对。
    expect(routeKeyOf(dictDataHttpPlugin(foundation, write))).toBe('/system/dict-data')
    expect(routeKeyOf(dictTypeHttpPlugin(foundation, write))).toBe('/system/dict-type')
    expect(routeKeyOf(configHttpPlugin(foundation, write))).toBe('/infra/config')

    // 同一份实例：三个模块读到的是同一个库里的同一批行。
    expect((await foundation.dictDataSimpleList()).length).toBe(1)
    expect(await foundation.dictTypeSimpleList()).toEqual([])
    expect(await foundation.configSimpleList({})).toEqual([])
  })
})

/** `createRoutePlugin` 把基址放在 Elysia 的 `config.prefix` 上（类型未公开）。 */
function routeKeyOf(app: unknown): unknown {
  return (app as { config?: { prefix?: unknown } }).config?.prefix
}
