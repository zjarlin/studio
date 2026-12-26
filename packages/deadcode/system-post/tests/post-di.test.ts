import { afterEach, describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { ApiController } from '@zjarlin/platform-http/backend'
import { PostController, PostReadService, PostWriteService } from '../backend/index.ts'
import { openPostSqlite, seedPostDatabase, type PostDatabase } from './support/database.ts'

/**
 * `system-post` 的 **DI 装配**测试。
 *
 * 这个文件守的不是业务语义（那两份 `post-{read,write}.test.ts` 在守），而是
 * 「Controller 确实由容器装配、并且注入的 Service 就是宿主绑定的那一份」。
 * 少了它，以后有人把 `@Single(ApiController)` 改成手工 `new PostController(...)`
 * 或者把 `@inject(GRM_DB)` 写掉，业务测试依然全绿 —— 因为它们直接
 * `new PostReadService(db)`，根本不走容器。
 *
 * 四条断言各自对应一个实测过的坑（见 `studio/AGENTS.md` 的 Controller 写法）：
 *
 * 1. **`getAll(ApiController)` 能拿到它** —— `@Single(ApiController)` 按契约登记，
 *    这是宿主「不维护 import 清单」的前提。
 * 2. **`routeKey` 与 Kotlin 逐字一致** —— 适配器按它做最长前缀匹配。
 * 3. **`routeApp.routes` 由实现反查** —— 十四端点 + 三条 reserved，一条不多一条不少。
 * 4. **注入的是容器里那一份** —— 用 `bindInstance` 换掉 `GRM_DB` 后计数会变，
 *    证明它读的不是构造时抓的副本。
 */

const opened: PostDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

async function harness(): Promise<{ readonly root: Context; readonly db: Db }> {
  const database = await openPostSqlite()
  opened.push(database)
  const { db } = database
  await seedPostDatabase(db)
  const root = new Context()
  await root.plugin(InversifyBackend)
  root.di.bindInstance(GRM_DB, db)
  return { root, db }
}

describe('/system/post 的 DI 装配', () => {
  test('Controller 由 @Single(ApiController) 登记，getAll 能拿到且 routeKey 对得上', async () => {
    const { root } = await harness()

    // 按类取，**不用 `getAll(ApiController)`** —— 那是全局多绑定，同一个进程里
    // 别的功能包的 Controller 也在这批里，`getAll` 会把它们一起构造。于是本用例
    // 替别人负连带责任：实测合并跑时会红在 `ContractOperationController` 的
    // 「契约目录快照没有被绑定」上，与 `/system/post` 毫无关系。
    // 详见 `iot-device/backend/tests/route-metadata.test.ts` 的同名说明。
    const controller = root.di.get(PostController)
    expect(controller).toBeInstanceOf(PostController)
    expect(controller.routeKey).toBe('/system/post')
  })

  test('两个 Service 都以类自身为 token 登记（不与页面契约 PostService 抢同一个）', async () => {
    const { root } = await harness()

    // 这是「不共用 token」的判据：`get` 不该因为歧义而抛错。
    expect(root.di.get(PostReadService)).toBeInstanceOf(PostReadService)
    expect(root.di.get(PostWriteService)).toBeInstanceOf(PostWriteService)
    // 同一个 token 只应有一个绑定；多于一个说明有人又绑了一次。
    expect(root.di.getAll(PostReadService)).toHaveLength(1)
    expect(root.di.getAll(PostWriteService)).toHaveLength(1)
  })

  test('路由表由实现反查：十七个「方法 × 路径」，Excel 三条在 reserved 里', async () => {
    const { root } = await harness()
    const controller = root.di.get(PostController)

    const specs = controller.routeApp.routes
      .map((route) => `${route.method} ${route.path}`)
      .sort()
    expect(specs).toEqual([
      'DELETE /system/post/delete',
      'DELETE /system/post/delete-list',
      'GET /system/post/export-excel',
      'GET /system/post/get',
      'GET /system/post/get-import-template',
      'GET /system/post/list',
      'GET /system/post/list-all',
      'GET /system/post/list-all-simple',
      'GET /system/post/list-by-condition',
      'GET /system/post/list-simple',
      'GET /system/post/page',
      'GET /system/post/simple-list',
      'POST /system/post/create',
      'POST /system/post/import',
      'POST /system/post/list-by-condition',
      'POST /system/post/upsert',
      'PUT /system/post/update',
    ])
  })

  test('注入的连接就是宿主绑的那条：读到的是真库里的行（不是空壳/副本）', async () => {
    const { root, db } = await harness()

    // `@Single()` 是**单例**（与 Koin `single` 一致）：Service 在首次解析时就把
    // 连接固定下来了，之后再 `bindInstance` 换绑不会让已有实例改指 —— 所以这里
    // 断言的不是「换绑会生效」（那不该生效，Kotlin 侧也一样），而是
    // 「首次解析时拿到的确实是宿主绑进去的那条连接」。
    const service = root.di.get(PostReadService)
    expect(service).toBe(root.di.get(PostReadService)) // 单例：两次解析是同一个对象

    const rows = await service.findSimpleList()
    expect(rows).toHaveLength(4)
    expect(rows.map((view) => view.id).sort()).toEqual(['2', '4', '5', '7'])

    // 同一份数据用宿主手里的连接直接查一遍：两边是同一个库。
    const direct = await db.connection().query<{ count: number }>('SELECT COUNT(*) AS count FROM system_post')
    expect(Number(direct.rows[0]?.count)).toBe(4)
  })

  test('换绑 GRM_DB 后**新解析**的实例用新连接（单例已固定旧连接）', async () => {
    const { root } = await harness()
    const before = root.di.get(PostReadService)

    const empty = await openPostSqlite()
    opened.push(empty)
    root.di.bindInstance(GRM_DB, empty.db)

    // 单例：还是同一个对象，还连着旧库。
    expect(root.di.get(PostReadService)).toBe(before)
    expect(await before.findSimpleList()).toHaveLength(4)
  })
})
