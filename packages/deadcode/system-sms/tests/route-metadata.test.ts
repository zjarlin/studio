import { describe, expect, test } from 'bun:test'
import { routeSpecsOf, type RouteSpec } from '@zjarlin/platform-http/backend'
import {
  smsCallbackHttpPlugin,
  smsChannelHttpPlugin,
  smsLogHttpPlugin,
  smsTemplateHttpPlugin,
} from '../backend/route.ts'
import type { SmsReadService } from '../backend/service/sms-read.ts'
import type { SmsService } from '../backend/service/sms-service.ts'
import type { SmsWriteService } from '../backend/service/sms-write.ts'

/**
 * `/system/sms*` 四个基址的**接口文档元数据**守卫。
 *
 * 接口库「同步后端 OpenAPI」把每个 operation 变成一张卡片：`summary` 是卡片标题、
 * `tags` 是分栏。没有 `summary` 时标题回落成 `operationId`
 * （`post_system_sms_callback_aliyun`），运维看到的是一个英文标识符；没有 `tags`
 * 时按路径前两段分组，`sms-channel` / `sms-template` / `sms-log` / `sms` 会被切成
 * 四栏，其中最后一栏只有一个 `callback`。
 *
 * ## 为什么直接 `new` 工厂而不是跑容器
 *
 * `route.ts` 的四个工厂是纯函数（`smsChannelHttpPlugin(read, write, sms)`），
 * 端点形状与文档字段都不依赖库 —— 这与 `backend-ts/tests/contracts/sms.test.ts`
 * 里「同一份路由跑真 sql.js」的分工不冲突：那一份守语义（分页边界、字典文案、
 * 写侧校验），这一份只守文档字段，跑容器只会让「漏了一个 `summary`」这条缺陷
 * 多绕一层装配。
 *
 * 唯一被真实求值的是 `smsCallbackHttpPlugin()`（零参数），它的四条**匿名**标注意义
 * 重大，所以那一条用例顺带把 `anonymous` 也钉住：`summary` 与 `anonymous` 写在
 * 同一个 `detail` 对象里，用 `{ detail: { summary } }` 覆盖掉前者的写法会让四条回调
 * 突然要令牌，而本仓的用例全绿 —— 服务商那边只会看到 401。
 */

const DOC_TAG = '短信'

/**
 * 四个基址应有多少条端点（与 `backend-ts/tests/contracts/sms.test.ts` 的匿名矩阵
 * 同一口径）：渠道 10（契约无 `SIMPLE_LIST`，只有两条手写读）、模板 15、日志 14、
 * 回调 4。
 */
const COUNTS: Readonly<Record<string, number>> = {
  '/system/sms-channel': 10,
  '/system/sms-template': 15,
  '/system/sms-log': 14,
  '/system/sms/callback': 4,
}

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

/**
 * 四个路由模块的文档投影。
 *
 * Service 用 `as` 空壳：工厂只把 handler 闭包起来、**不调用**它们，所以这四条
 * 路由表在这个上下文里就是纯数据。用真 Service 需要一条 sql.js 库 + 契约快照，
 * 而那份夹具在这里一分钱都不增加判据。
 */
interface SmsRouteApp {
  readonly routeKey: string
  readonly routes: readonly RouteSpec[]
}

function routeApps(): readonly SmsRouteApp[] {
  const read = {} as SmsReadService
  const write = {} as SmsWriteService
  const sms = {} as SmsService
  return [
    { routeKey: '/system/sms-channel', routes: routeSpecsOf(smsChannelHttpPlugin(read, write, sms)) },
    { routeKey: '/system/sms-template', routes: routeSpecsOf(smsTemplateHttpPlugin(read, write, sms)) },
    { routeKey: '/system/sms-log', routes: routeSpecsOf(smsLogHttpPlugin(read, write)) },
    { routeKey: '/system/sms/callback', routes: routeSpecsOf(smsCallbackHttpPlugin()) },
  ]
}

function appOf(routeKey: string): SmsRouteApp {
  const app = routeApps().find((item) => item.routeKey === routeKey)
  if (app === undefined) {
    throw new Error(`${routeKey} 的 HttpPlugin 没构造出来（工厂改了签名？）`)
  }
  return app
}

function summaryOf(routes: readonly RouteSpec[], method: string, path: string): string {
  const route = routes.find((item) => item.method === method && item.path === path)
  if (route === undefined) {
    // 「找不到这条端点」与「这条端点没有 summary」是两种缺陷，报错必须分开：
    // 合成 `!` 断言时前者会变成 `undefined.summary` 的 TypeError。
    throw new Error(`${method} ${path} 没有注册（端点表变了，不是文档字段的事）`)
  }
  return metaOf(route).summary
}

describe('/system/sms* 的文档元数据', () => {
  test('四个基址逐条有 summary，且 tags 只有「短信」一个词', () => {
    const apps = routeApps()
    // 条数在这里再数一遍：补 `detail` 时顺手多注册/少注册一条，匿名矩阵那一份
    // 也会红，但两份都红时**这一条**的报错更先指出「是补文档这一轮动的」。
    expect(apps.map((app) => app.routeKey).sort()).toEqual(Object.keys(COUNTS).sort())

    for (const app of apps) {
      expect(app.routes).toHaveLength(COUNTS[app.routeKey]!)
      for (const route of app.routes) {
        // 两个断言分开写：「没有 tags」与「tags 是别的词」修法不同，
        // 合成 `toEqual(['短信'])` 时两者在报错里长得一样。
        expect(metaOf(route).tags).toEqual([DOC_TAG])
      }
    }
  })

  test('模板与日志的六个 SIMPLE_LIST 别名共用同一句', () => {
    const aliases = [
      'simple-list', 'list', 'list-all', 'list-by-condition', 'list-simple', 'list-all-simple',
    ]
    for (const [routeKey, expected] of [
      ['/system/sms-template', '查询短信模板列表'],
      ['/system/sms-log', '查询短信日志列表'],
    ] as const) {
      const routes = appOf(routeKey).routes
      for (const alias of aliases) {
        expect(summaryOf(routes, 'GET', `${routeKey}/${alias}`)).toBe(expected)
      }
    }
  })

  test('渠道的两条手写读有**自己**的 summary（语义与通用 simpleList 不同）', () => {
    const routes = appOf('/system/sms-channel').routes
    // 这两条都指向 `SmsService.findEnabledChannels()`：恒 `status = 1`、不读任何
    // 查询参数。写成通用词表的「查询短信渠道列表」会让调用方以为它能按 `?status=0` 筛。
    expect(summaryOf(routes, 'GET', '/system/sms-channel/simple-list')).toBe('查询启用中的短信渠道')
    expect(summaryOf(routes, 'GET', '/system/sms-channel/list-all-simple')).toBe('查询启用中的短信渠道')
    // 通道没有 `SIMPLE_LIST`（契约里就没有），所以那四个别名**不能**出现在表里：
    // 多注册一条会让 JVM 上的 404 变成 `405|-`，匿名探测据此能读出「这个端点其实有」。
    for (const alias of ['list', 'list-all', 'list-simple']) {
      expect(routes.some((route) => route.path === `/system/sms-channel/${alias}`)).toBe(false)
    }
  })

  test('四条回调各有厂商中文名，且 anonymous 与 summary 写在同一个 detail 里', () => {
    const routes = appOf('/system/sms/callback').routes
    const expected: Readonly<Record<string, string>> = {
      aliyun: '接收阿里云短信回执',
      tencent: '接收腾讯云短信回执',
      huawei: '接收华为云短信回执',
      qiniu: '接收七牛云短信回执',
    }
    for (const [provider, summary] of Object.entries(expected)) {
      const path = `/system/sms/callback/${provider}`
      expect(summaryOf(routes, 'POST', path)).toBe(summary)
      // 这两条判据必须同时成立：`summary` 与 `anonymous` 是同一个 `detail` 对象上的
      // 两个键。分两次传 `detail` 会让后者覆盖前者（回调突然要令牌），
      // 而只传 `{ summary }` 会让 `anonymous` 丢（回调变成 401）。
      expect(routes.find((route) => route.path === path)!.anonymous).toBe(true)
    }
  })

  test('`send-sms` 有自己的 summary（不是模板 CRUD 词表里的那句）', () => {
    const routes = appOf('/system/sms-template').routes
    expect(summaryOf(routes, 'POST', '/system/sms-template/send-sms')).toBe('按模板发送短信')
    // 日志基址上**没有** `send-sms`（JVM 上 404）：补一条会让匿名矩阵从
    // `404|404` 变成 `405|-`。「补文档时顺手补一条端点」正是它最容易被打破的时机。
    expect(appOf('/system/sms-log').routes.some((route) => route.path.endsWith('/send-sms'))).toBe(false)
  })
})
