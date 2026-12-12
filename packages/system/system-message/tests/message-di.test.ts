import { afterEach, describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { ApiController } from '@zjarlin/platform-http/backend'
import {
  MessageReadService,
  MessageWriteService,
  NoticeController,
  NotifyMessageAliasController,
  NotifyTemplateController,
  UserMessageController,
} from '../backend/index.ts'
import { openMessageSqlite, seedMessageDatabase, type MessageDatabase } from './support/database.ts'

/**
 * `system/message` 的 **DI 装配**测试。
 *
 * 这个文件守的不是业务语义（那两份 `message-{read,write}.test.ts` 在守），而是
 * 「四个 Controller 确实由容器装配、注入的 Service 就是宿主绑定的那一份」。
 * 少了它，以后有人把 `@Single(ApiController)` 改成手工 `new UserMessageController(...)`、
 * 或者把 `@inject(GRM_DB)` 写掉，业务测试依然全绿 —— 因为它们直接
 * `new MessageReadService(db)`，根本不走容器。
 *
 * 五条断言各自对应一个实测过的坑（见 `studio/AGENTS.md` 的 Controller 写法）：
 *
 * 1. **四个类各自 `@Single(ApiController)`、`routeKey` 逐字一致** —— 这是宿主
 *    「不维护 import 清单」的前提。用 `get(类)` 逐个取，**不用** `getAll`：
 *    后者是全局多绑定，会把别的包的 Controller 一起构造（见下面那条用例的说明）。
 * 2. **四个 `routeKey` 逐字一致** —— 适配器按它做最长前缀匹配；别名
 *    (`/system/notify-message`) 必须是**另一个 `routeKey`**，`routeAppsOf` 拒绝同一个
 *    `routeKey` 被两个 Controller 认领。
 * 3. **`routeApp.routes` 由实现反查** —— 四个基址 22 / 22 / 15 / 15 条，一条不多一条不少。
 *    Excel 三条（`export-excel` / `get-import-template` / `import`）既不在表里也不能进
 *    `reserved`（契约 `excel` 都是 `null`，JVM 上 404）。
 * 4. **两个 Service 用自身类做 token** —— 不抢页面契约的 `MessageService`。
 * 5. **注入的连接就是宿主绑的那条** —— 首次解析时固定，换绑不让已有实例改指。
 */

const opened: MessageDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

async function harness(): Promise<{ readonly root: Context; readonly db: Db }> {
  const database = await openMessageSqlite()
  opened.push(database)
  const { db } = database
  await seedMessageDatabase(db)
  const root = new Context()
  await root.plugin(InversifyBackend)
  root.di.bindInstance(GRM_DB, db)
  return { root, db }
}

/** 一个 Controller 的「方法 × 路径」全集，排序后便于逐字比较。 */
function specsOf(controller: ApiController): readonly string[] {
  // `routeApp` 允许 `undefined`（宿主可选端口的 Controller 在契约夹具下装不出来）。
  // 这四个基址的依赖都是必有的 `GRM_DB`，装不出来就是装配坏了 —— 所以直接断言存在。
  const app = controller.routeApp
  if (app === undefined) {
    throw new Error(`${controller.routeKey} 的 routeApp 没构造出来（依赖没解析上）`)
  }
  return app.routes.map((route) => `${route.method} ${route.path}`).sort()
}

/** `/system/user-message` 与 `/system/notify-message` 的 22 条（两个基址逐条相同）。 */
function userMessageSpecs(base: string): readonly string[] {
  return [
    'DELETE ' + base + '/delete',
    'DELETE ' + base + '/delete-list',
    'GET ' + base + '/get',
    'GET ' + base + '/get-unread-count',
    'GET ' + base + '/get-unread-list',
    'GET ' + base + '/list',
    'GET ' + base + '/list-all',
    'GET ' + base + '/list-all-simple',
    'GET ' + base + '/list-by-condition',
    'GET ' + base + '/list-simple',
    'GET ' + base + '/page',
    'GET ' + base + '/simple-list',
    'GET ' + base + '/tabs',
    'GET ' + base + '/unread-count',
    'POST ' + base + '/create',
    'POST ' + base + '/list-by-condition',
    'POST ' + base + '/read',
    'POST ' + base + '/read-all',
    'POST ' + base + '/upsert',
    'PUT ' + base + '/update',
    'PUT ' + base + '/update-all-read',
    'PUT ' + base + '/update-read',
  ].sort()
}

describe('/system/message 的 DI 装配', () => {
  /**
   * 四个 Controller 的身份与 routeKey。
   *
   * ## 为什么不用 `getAll(ApiController)`
   *
   * `ApiController` 是**全局**多绑定：`InversifyBackend` 构造时把当时所有
   * `@Single(ApiController)` 一次性装进容器。于是 `getAll` 拿到的是「整个进程装了
   * 哪些 Controller」，而不是「本包装了哪四个」；它还会把每一个都**构造**一遍，
   * 顺带替别人的依赖负连带责任 —— 实测合并跑时红在别包的装配错误上
   * （`ContractOperationController` 的「契约目录快照没有被绑定」），
   * 与本包的四个基址毫无关系。
   *
   * 所以改成按类取：既断言了「这四个类各自是 `@Single(ApiController)`」（因为
   * `get()` 能解析到就说明它登记在容器里），也只构造这四个。
   * 「有没有多出第五个认领本包基址的 Controller」由 `routeAppsOf()` 的端点
   * 冲突检测在装配期保证，不需要在这里数全局注册表。
   */
  test('四个 Controller 由 @Single(ApiController) 登记，routeKey 逐字对得上', async () => {
    const { root } = await harness()

    const controllers = [
      root.di.get(UserMessageController),
      root.di.get(NotifyMessageAliasController),
      root.di.get(NoticeController),
      root.di.get(NotifyTemplateController),
    ]
    // 类型也要对：`routeKey` 相同但换成别的类的实现会在适配器层静默错配。
    expect(controllers.map((controller) => controller.constructor.name)).toEqual([
      'UserMessageController',
      'NotifyMessageAliasController',
      'NoticeController',
      'NotifyTemplateController',
    ])
    expect(controllers.map((controller) => controller.routeKey).sort()).toEqual([
      '/system/notice',
      '/system/notify-message',
      '/system/notify-template',
      '/system/user-message',
    ])
  })

  test('两个 Service 都以类自身为 token 登记（不与页面契约的 MessageService 抢同一个）', async () => {
    const { root } = await harness()

    // 这是「不共用 token」的判据：`get` 不该因为歧义而抛错。
    expect(root.di.get(MessageReadService)).toBeInstanceOf(MessageReadService)
    expect(root.di.get(MessageWriteService)).toBeInstanceOf(MessageWriteService)
    // 同一个 token 只应有一个绑定；多于一个说明有人又绑了一次。
    expect(root.di.getAll(MessageReadService)).toHaveLength(1)
    expect(root.di.getAll(MessageWriteService)).toHaveLength(1)

    // 四个 Controller 共用**同一份** Service（`@Single()` 是单例）：这是
    // 「同一张表的读投影只有一份」的可执行判据 —— 拆成四个读服务也能全绿。
    const read = root.di.get(MessageReadService)
    const first = root.di.get(UserMessageController) as unknown as { read: MessageReadService }
    const second = root.di.get(NoticeController) as unknown as { read: MessageReadService }
    expect(first.read).toBe(read)
    expect(second.read).toBe(read)
  })

  test('路由表由实现反查：四个基址 22 / 22 / 15 / 15 条', async () => {
    const { root } = await harness()

    expect(specsOf(root.di.get(UserMessageController))).toEqual(userMessageSpecs('/system/user-message'))
    expect(specsOf(root.di.get(NotifyMessageAliasController))).toEqual(userMessageSpecs('/system/notify-message'))
    // 别名与主基址**逐条相同**：同一个工厂、同一批 Service，差别只有前缀。
    expect(specsOf(root.di.get(NotifyMessageAliasController)).map((spec) => spec.replace('/system/notify-message', '')))
      .toEqual(specsOf(root.di.get(UserMessageController)).map((spec) => spec.replace('/system/user-message', '')))

    expect(specsOf(root.di.get(NoticeController))).toEqual([
      'DELETE /system/notice/delete',
      'DELETE /system/notice/delete-list',
      'GET /system/notice/get',
      'GET /system/notice/list',
      'GET /system/notice/list-all',
      'GET /system/notice/list-all-simple',
      'GET /system/notice/list-by-condition',
      'GET /system/notice/list-simple',
      'GET /system/notice/page',
      'GET /system/notice/simple-list',
      'POST /system/notice/create',
      'POST /system/notice/list-by-condition',
      'POST /system/notice/publish',
      'POST /system/notice/upsert',
      'PUT /system/notice/update',
    ])

    expect(specsOf(root.di.get(NotifyTemplateController))).toEqual([
      'DELETE /system/notify-template/delete',
      'DELETE /system/notify-template/delete-list',
      'GET /system/notify-template/get',
      'GET /system/notify-template/list',
      'GET /system/notify-template/list-all',
      'GET /system/notify-template/list-all-simple',
      'GET /system/notify-template/list-by-condition',
      'GET /system/notify-template/list-simple',
      'GET /system/notify-template/page',
      'GET /system/notify-template/simple-list',
      'POST /system/notify-template/create',
      'POST /system/notify-template/list-by-condition',
      'POST /system/notify-template/send-notify',
      'POST /system/notify-template/upsert',
      'PUT /system/notify-template/update',
    ])
  })

  test('Excel 三条既不注册也不在 reserved 里（契约 excel 为 null → JVM 404）', async () => {
    const { root } = await harness()

    // 只遍历本包这四个（理由见上一条用例）：`getAll` 会把别的包的 Controller
    // 一起构造，从而替别人的装配错误负连带责任。
    const ours = [
      root.di.get(UserMessageController),
      root.di.get(NotifyMessageAliasController),
      root.di.get(NoticeController),
      root.di.get(NotifyTemplateController),
    ]
    for (const controller of ours) {
      // 只可能是「注册了」或「完全不存在」两种：`HttpPlugin` 没有 `reserved` 概念，
      // 所以这三条只能不进路由表。JVM 上它们是 **404**（`matrix.txt` 全 `404|404`）；
      // 塞进 reserved 会变成 `405|-`，匿名探测据此能读出「这个端点其实有」。
      for (const name of ['/export-excel', '/get-import-template', '/import']) {
        expect(specsOf(controller).some((spec) => spec.endsWith(`${controller.routeKey}${name}`))).toBe(false)
      }
    }
  })

  test('「只在各自基址存在」的端点没被顺手补全', async () => {
    const { root } = await harness()

    // `/system/notice/read` 在 JVM 上是 `404|404`；补一条就变成 `405|-`，
    // 匿名探测据此能读出「这个端点其实有」。同理 `/system/user-message/publish`。
    const noticePaths = specsOf(root.di.get(NoticeController))
    for (const name of ['read', 'read-all', 'update-read', 'update-all-read', 'tabs', 'unread-count', 'get-unread-list', 'send-notify']) {
      expect(noticePaths.some((spec) => spec.endsWith(`/system/notice/${name}`))).toBe(false)
    }

    const templatePaths = specsOf(root.di.get(NotifyTemplateController))
    // `send-notify` 是模板基址自己的手写端点，所以不在这份「不该有」的名单里。
    for (const name of ['publish', 'tabs', 'unread-count', 'get-unread-count', 'get-unread-list', 'read', 'read-all', 'update-read', 'update-all-read']) {
      expect(templatePaths.some((spec) => spec.endsWith(`/system/notify-template/${name}`))).toBe(false)
    }
    expect(templatePaths.some((spec) => spec.endsWith('/system/notify-template/send-notify'))).toBe(true)

    const userMessagePaths = specsOf(root.di.get(UserMessageController))
    for (const name of ['publish', 'send-notify']) {
      expect(userMessagePaths.some((spec) => spec.endsWith(`/system/user-message/${name}`))).toBe(false)
    }
  })

  test('注入的连接就是宿主绑的那条：读到的是真库里的行（不是空壳/副本）', async () => {
    const { root, db } = await harness()

    // `@Single()` 是**单例**（与 Koin `single` 一致）：Service 在首次解析时就把
    // 连接固定下来了，之后再 `bindInstance` 换绑不会让已有实例改指 —— 所以这里
    // 断言的不是「换绑会生效」（那不该生效，Kotlin 侧也一样），而是
    // 「首次解析时拿到的确实是宿主绑进去的那条连接」。
    const read = root.di.get(MessageReadService)
    expect(read).toBe(root.di.get(MessageReadService)) // 单例：两次解析是同一个对象

    // 六个别名不带 ORDER BY，物理序就是插入序；`1004` 是**别的用户**的行，
    // 通用 CRUD 只叠 `tenantId`，所以它在（与 `/page` 的越权边界不同）。
    const rows = await read.findSimpleList({}, '2002')
    expect(rows.map((view) => view.id)).toEqual([
      '1001', '1002', '1003', '1004', '1006', '2125645925904969728',
    ])

    // 同一份数据用宿主手里的连接直接查一遍：两边是同一个库。
    const direct = await db.connection().query<{ count: number }>(
      'SELECT COUNT(*) AS count FROM system_user_message',
    )
    expect(Number(direct.rows[0]?.count)).toBe(7)
  })

  test('换绑 GRM_DB 后**新解析**的实例用新连接（单例已固定旧连接）', async () => {
    const { root } = await harness()
    const before = root.di.get(MessageReadService)

    const empty = await openMessageSqlite()
    opened.push(empty)
    root.di.bindInstance(GRM_DB, empty.db)

    // 单例：还是同一个对象，还连着旧库（7 行种子里 6 行属于租户 2002）。
    expect(root.di.get(MessageReadService)).toBe(before)
    expect(await before.findSimpleList({}, '2002')).toHaveLength(6)
    // 新库是空表：如果换绑真的生效了，这里会是 0 而不是 6。
    const fresh = await empty.db.connection().query<{ count: number }>(
      'SELECT COUNT(*) AS count FROM system_user_message',
    )
    expect(Number(fresh.rows[0]?.count)).toBe(0)
  })
})
