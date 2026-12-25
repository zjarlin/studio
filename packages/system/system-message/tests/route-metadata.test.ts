import { afterEach, describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { ApiController, routeSpecsOf } from '@zjarlin/platform-http/backend'
import type { RouteSpec } from '@zjarlin/platform-http/backend'
// 副作用 import 必须在这里：`@Single(ApiController)` 的装饰器只在模块求值时登记 provider，
// 少了它容器里解析不到本包的四个 Controller，而症状是「四个基址都没有 Controller」——
// 看起来像装配坏了，实际只是这份用例没 import。`MESSAGE_CRUD_ROUTES` 顺带在下面用上。
import {
  MESSAGE_CRUD_ROUTES,
  NoticeController,
  NotifyMessageAliasController,
  NotifyTemplateController,
  UserMessageController,
} from '../backend/index.ts'
import { openMessageSqlite, seedMessageDatabase, type MessageDatabase } from './support/database.ts'

/**
 * `/system/message` 四个基址的**接口文档元数据**守卫。
 *
 * 接口库「同步后端 OpenAPI」把每个 operation 变成一张卡片：`summary` 是卡片标题、
 * `tags` 是分栏。没有 `summary` 时标题回落成 `operationId`
 * （`get_system_user_message_page`），运维看到的是一个英文标识符；没有 `tags` 时
 * 按路径前两段分组，于是 `user-message` / `notify-message` / `notice` /
 * `notify-template` 会被劈成四个只在名字上不同的栏。
 *
 * ## 为什么这份用例逐条断言而不是只数条数
 *
 * 74 个 operation 分布在四个基址上，其中 22/22 这一对是**同一个工厂**装出来的、
 * 15/15 那一对是两个工厂各装一半（十四个通用 CRUD + 一条手写命令）。漏掉一条
 * 不会有任何编译错误：症状只是接口库里多一张叫 `post_system_notice_publish`
 * 的卡片。所以判据必须是「每一条都有」，而不是「我补过 notice 了」。
 *
 * ## 与 `message-di.test.ts` 的分工
 *
 * 那一份守**端点表**（22/22/15/15、别名逐条相同、Excel 三条不注册）；这一份守
 * **文档字段**。两份都从 `routeApp.routes` 读，但一份断言「有哪些」，另一份断言
 * 「每条带了什么」—— 合并成一份会让「补文档时顺手改了路由」这件事只能靠肉眼发现。
 */

const opened: MessageDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

async function harness(): Promise<Context> {
  const database = await openMessageSqlite()
  opened.push(database)
  const { db }: { db: Db } = database
  await seedMessageDatabase(db)
  const root = new Context()
  await root.plugin(InversifyBackend)
  root.di.bindInstance(GRM_DB, db)
  return root
}

/** 唯一的那个分栏词：四个基址同一领域，只允许出现一次这个字符串。 */
const DOC_TAG = '消息通知'

/** 一条路由的文档字段；缺任何一个都当缺陷，而不是「空字符串也算有」。 */
function metaOf(route: RouteSpec): { readonly summary: string; readonly tags: readonly string[] } {
  const summary = route.summary
  const tags = route.tags
  if (typeof summary !== 'string' || summary.trim() === '') {
    throw new Error(`${route.method} ${route.path} 没有 summary（卡片标题会回落成 operationId）`)
  }
  if (tags === undefined || tags.length === 0) {
    throw new Error(`${route.method} ${route.path} 没有 tags（分栏会回落成路径前两段）`)
  }
  return { summary, tags }
}

/** 四个基址 → 它们应有的条数（与 `message-di.test.ts` 的端点表逐字同一口径）。 */
const COUNTS: Readonly<Record<string, number>> = {
  '/system/user-message': 22,
  '/system/notify-message': 22,
  '/system/notice': 15,
  '/system/notify-template': 15,
}

/**
 * 一个基址的 `RouteSpec[]`。
 *
 * 按 `routeKey` 从**本包的四个 Controller 类**里挑，不用 `getAll(ApiController)`：
 * 后者是全局多绑定，会把别的包的 Controller 一起构造，于是本用例会替别人的装配
 * 错误负连带责任（实测合并跑时红在 `ContractOperationController` 的「契约目录
 * 快照没有被绑定」上）。理由详见 `message-di.test.ts` 的同名说明。
 */
/**
 * `routeKey` → 容器里那个 Controller 实例。
 *
 * 写成函数而不是 `Record<routeKey, 类>` 是为了让类型收敛在**具体类**上 ——
 * `Record<string, typeof ApiController>` 那种表会让 `root.di.get(type)` 的
 * 泛型退化成抽象基类，`routeApp` 也就丢了具体类型。
 */
function controllerOf(root: Context, routeKey: string): ApiController {
  switch (routeKey) {
    case '/system/notice':
      return root.di.get(NoticeController)
    case '/system/notify-message':
      return root.di.get(NotifyMessageAliasController)
    case '/system/notify-template':
      return root.di.get(NotifyTemplateController)
    case '/system/user-message':
      return root.di.get(UserMessageController)
    default:
      throw new Error(`${routeKey} 不在本包的四条链里（用例表写错了，不是装配的事）`)
  }
}

function routesOf(root: Context, routeKey: string): readonly RouteSpec[] {
  const controller = controllerOf(root, routeKey)
  const app = controller.routeApp
  if (app === undefined) {
    throw new Error(`${routeKey} 的 routeApp 没构造出来（依赖没解析上）`)
  }
  // `app.routes` 是 Elysia 的原始路由（文档字段在 `hooks.detail` 里），
  // 与 `RouteSpec` 的扁平形状不是一回事；投影走 `routeSpecsOf` 这唯一出口。
  return routeSpecsOf(app)
}

describe('/system/message 的文档元数据', () => {
  test('四个基址逐条有 summary，且 tags 只有「消息通知」一个词', async () => {
    const root = await harness()
    // 条数在这里再数一遍：补 `detail` 时顺手多注册/少注册一条，端点表那份额外的
    // 用例也会红，但两份都红时**这一条**的报错更先指出「是补文档这一轮动的」。
    expect(Object.keys(COUNTS).sort()).toEqual(
      Object.keys(COUNTS).map((routeKey) => controllerOf(root, routeKey).routeKey).sort(),
    )

    for (const [routeKey, expected] of Object.entries(COUNTS)) {
      const routes = routesOf(root, routeKey)
      expect(routes).toHaveLength(expected)
      for (const route of routes) {
        // 两个断言分开写：合成 `toEqual(['消息通知'])` 时，「没有 tags」与
        // 「tags 是别的词」在报错里长得一样，而修法完全不同。
        expect(metaOf(route).tags).toEqual([DOC_TAG])
      }
    }
  })

  test('summary 是「动作 + 对象」，六个 SIMPLE_LIST 别名共用同一句', async () => {
    const root = await harness()
    const routes = routesOf(root, '/system/notice')
    const summaryOf = (method: string, path: string): string =>
      metaOf(routes.find((route) => route.method === method && route.path === path)!).summary

    expect(summaryOf('POST', '/system/notice/create')).toBe('新建公告')
    expect(summaryOf('POST', '/system/notice/upsert')).toBe('新建或更新公告')
    expect(summaryOf('PUT', '/system/notice/update')).toBe('修改公告')
    expect(summaryOf('DELETE', '/system/notice/delete')).toBe('删除公告')
    expect(summaryOf('DELETE', '/system/notice/delete-list')).toBe('批量删除公告')
    expect(summaryOf('GET', '/system/notice/get')).toBe('按主键查询公告')
    expect(summaryOf('GET', '/system/notice/page')).toBe('分页查询公告')
    expect(summaryOf('POST', '/system/notice/list-by-condition')).toBe('按条件查询公告')
    // 六个别名 + `/page` 是同一件事的不同入口（旧 Avue 页面用 `/list`、选择器用
    // `/list-all-simple`），接口库里不该出现六个叫法不同的同一张卡片。
    for (const alias of [
      '/system/notice/simple-list',
      '/system/notice/list',
      '/system/notice/list-all',
      '/system/notice/list-by-condition',
      '/system/notice/list-simple',
      '/system/notice/list-all-simple',
    ]) {
      expect(summaryOf('GET', alias)).toBe('查询公告列表')
    }
    // 公告自己的手写命令。
    expect(summaryOf('POST', '/system/notice/publish')).toBe('发布公告')
  })

  test('别名基址与主基址的文档字段逐条相同（同一个工厂，一处声明两处生效）', async () => {
    const root = await harness()
    const primary = routesOf(root, '/system/user-message')
    const alias = routesOf(root, '/system/notify-message')
    expect(alias).toHaveLength(primary.length)

    // 同一个工厂装两遍：把 `metadata` 复制成第二份常量、或给别名另写一套 `detail`，
    // 都会让这两句不再相等 —— 而症状是「同一张表在接口库里有两种叫法」。
    const summaryAt = (routes: readonly RouteSpec[], suffix: string): string =>
      metaOf(routes.find((route) => route.path.endsWith(suffix))!).summary
    for (const suffix of ['/page', '/get', '/list', '/create', '/delete-list', '/tabs', '/read-all']) {
      expect(summaryAt(alias, suffix)).toBe(summaryAt(primary, suffix))
    }
  })

  test('用户消息那一族的手写端点各有自己的 summary（不是通用词表里的那句）', async () => {
    const root = await harness()
    const routes = routesOf(root, '/system/user-message')
    const summaryOf = (method: string, path: string): string =>
      metaOf(routes.find((route) => route.method === method && route.path === path)!).summary

    expect(summaryOf('GET', '/system/user-message/tabs')).toBe('查询消息页签')
    expect(summaryOf('GET', '/system/user-message/unread-count')).toBe('统计未读条数')
    expect(summaryOf('GET', '/system/user-message/get-unread-list')).toBe('查询未读消息')
    expect(summaryOf('POST', '/system/user-message/read')).toBe('标记单条已读')
    expect(summaryOf('POST', '/system/user-message/read-all')).toBe('全部标记已读')
    expect(summaryOf('PUT', '/system/user-message/update-read')).toBe('按编号批量标记已读')
    // 四条命令两两不同：`read` 与 `read-all` 不是一件事（单条 vs 全部），
    // `update-read` 与 `update-all-read` 也不是（按 ids vs 全量且恒回 `true`）。
    expect(new Set([
      summaryOf('POST', '/system/user-message/read'),
      summaryOf('POST', '/system/user-message/read-all'),
      summaryOf('PUT', '/system/user-message/update-read'),
      summaryOf('PUT', '/system/user-message/update-all-read'),
    ]).size).toBe(4)
  })

  test('声明表（MESSAGE_CRUD_ROUTES）与路由表读到同一个名字', async () => {
    // 同一份动作词表在两处用：端点账（用例问「应该有哪几条」）与接口文档。
    // 各写一份词表就会漂移，而漂移的症状是「文档里叫新建用户消息、端点账里叫 create」。
    const routeSummaries = routesOf(await harness(), '/system/user-message').map((route) => route.summary)
    for (const spec of MESSAGE_CRUD_ROUTES) {
      expect(routeSummaries).toContain(spec.summary)
      expect(spec.tags).toEqual([DOC_TAG])
    }
  })

  test('`notify-template` 的 send-notify 与 notice 的 publish 各有名字（同前缀不同动作）', async () => {
    const root = await harness()
    const template = routesOf(root, '/system/notify-template')
    expect(metaOf(template.find((route) => route.path === '/system/notify-template/send-notify')!).summary)
      .toBe('发送通知')
    // 模板基址上**没有** publish（JVM 上 404），这条负向判据在 `message-di.test.ts`
    // 里已有；这里再钉一次是因为「补文档时顺手补一条端点」正是它最容易被打破的时机。
    expect(template.some((route) => route.path.endsWith('/publish'))).toBe(false)
  })
})
