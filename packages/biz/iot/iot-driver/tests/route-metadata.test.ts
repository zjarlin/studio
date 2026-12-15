import { describe, expect, test } from 'bun:test'
import { routeSpecsOf, type AnyElysia, type RouteSpec } from '@zjarlin/platform-http/backend'
import { DriverController } from '../backend/controller/driver-controller.ts'

/**
 * `/iot/driver` 十二条端点的**文档元数据**守卫（接口库的卡片标题与分栏）。
 *
 * ## 为什么这份用例从装配包搬过来
 *
 * 拆包前这些端点里有两条注册在 `iot-assembly`：`/iot/driver/capabilities`（数据面，
 * 现在归驱动包）与装配包自己的一份。同一件事的守卫散在两个包里，症状是
 * 「端点搬走了、守卫留在原地」—— 装配包那份继续绿（它守的是自己那几条），
 * 驱动包这边新写的端点一条都没被守住。
 *
 * 所以整条链的守卫跟着端点一起搬：`iot-assembly/backend/tests/route-metadata.test.ts`
 * 里那条 `/iot/driver/capabilities` 已经从原来的计数里删掉，对应断言在这里。
 *
 * ## 断言「路由表」而不是渲染出的文档
 *
 * `RouteSpec.summary` / `.tags` 是**唯一**进文档的通道：`routesOf()` 从
 * `hooks.detail` 读，`openapi.ts` 再投影成 operation 的两格。渲染那一层已有
 * `platform-http/tests/openapi.test.ts` 逐格钉住，`backend-ts` 的
 * `tests/contracts/api-docs.test.ts` 又从真宿主打一遍全量。
 *
 * ## 为什么不需要真容器
 *
 * 端点里的 `probeResponse()` 只在 handler 闭包里被调（`resolvePlcProbe()` 也是
 * 调用期才解析），构造路由表时一个都不碰。`new DriverController()` 没有构造参数，
 * 所以这里连 `null as never` 都不需要。
 */

const DRIVER_TAG = '驱动程序'

function driverApp(): AnyElysia {
  // 路由表只在构造期生成；这里没有请求进来，所以连接端口不会被调用。
  return new DriverController({} as never).routeApp
}

const idOf = (route: RouteSpec): string => `${route.method} ${route.path}`

describe('/iot/driver 的文档元数据', () => {
  test('十二条端点，全部挂在 `/iot/driver` 前缀下', () => {
    const routes = routeSpecsOf(driverApp())
    expect(routes.map(idOf).sort()).toEqual([
      'GET /iot/driver/capabilities',
      'GET /iot/driver/capabilities/:key',
      'GET /iot/driver/capability-group-list',
      'GET /iot/driver/capability-list',
      'GET /iot/driver/list',
      'GET /iot/driver/match',
      'GET /iot/driver/rest-endpoint-list',
      'GET /iot/driver/test',
      'POST /iot/driver/config/validate',
      'POST /iot/driver/decode-preview',
      'POST /iot/driver/encode-preview',
      'POST /iot/driver/health-check',
    ])
  })

  test('每条都有非空 summary，且不是路径 / operationId 风格', () => {
    const problems: string[] = []
    for (const route of routeSpecsOf(driverApp())) {
      const summary = route.summary
      if (typeof summary !== 'string' || summary.trim() === '') {
        problems.push(`${idOf(route)}：缺 summary（卡片标题会回落成 operationId）`)
        continue
      }
      if (summary.includes('/') || summary.includes('{')) problems.push(`${idOf(route)}：summary 像路径（${summary}）`)
      if (/^[a-z]+(_[a-z]+){2,}$/.test(summary)) problems.push(`${idOf(route)}：summary 是 operationId 风格（${summary}）`)
    }
    expect(problems).toEqual([])
  })

  test('分栏恒为「驱动程序」，且没有第二条中文栏目', () => {
    const tags = new Set(routeSpecsOf(driverApp()).flatMap((route) => route.tags ?? []))
    expect([...tags]).toEqual([DRIVER_TAG])
  })

  test('十二条标题逐条对齐（`capabilities` 与 `capability-list` 同名不同形，不能写成一句）', () => {
    /**
     * 这两条**同源不同形**：`capabilities` 返回库的 `Capability[]`（含 configSchema /
     * bindingSchema），`capability-list` 返回前端的 `IotDriverCapabilityVO[]`（拍平）。
     * 标题写成同一句会让接口库里出现两张一样的卡片，而调哪张都对不上返回结构。
     */
    const summaries = new Map(routeSpecsOf(driverApp()).map((route) => [idOf(route), route.summary ?? '']))
    expect(summaries).toEqual(new Map([
      ['GET /iot/driver/list', '查询驱动列表'],
      ['GET /iot/driver/capabilities', '查询协议编解码能力清单'],
      ['GET /iot/driver/capability-list', '查询驱动能力列表'],
      ['GET /iot/driver/capability-group-list', '按厂商分组查询驱动能力'],
      ['GET /iot/driver/capabilities/:key', '查询单个协议编解码能力'],
      ['GET /iot/driver/rest-endpoint-list', '查询驱动 REST 端点清单'],
      ['GET /iot/driver/test', '试连一个驱动连接'],
      ['GET /iot/driver/match', '按协议匹配可用驱动'],
      ['POST /iot/driver/config/validate', '校验协议接入配置'],
      ['POST /iot/driver/decode-preview', '解码驱动报文预览'],
      ['POST /iot/driver/encode-preview', '编码驱动报文预览'],
      ['POST /iot/driver/health-check', '检查驱动能力健康状态'],
    ]))
  })

  test('十二条都不匿名（驱动目录只对已登录主体开放）', () => {
    for (const route of routeSpecsOf(driverApp())) {
      expect({ route: idOf(route), anonymous: route.anonymous }).toEqual({ route: idOf(route), anonymous: undefined })
    }
  })

  test('没有 rawBody / rawResponse：这十二条全是纯 JSON 读写', () => {
    /**
     * `detail` 是一个整体对象；写 `{ detail: … }` 会**覆盖**掉原有的 `rawBody` /
     * `rawResponse` 开关（两者都是可选键，类型检查完全允许）。反过来，这里也不可能
     * 多出开关 —— 驱动目录没有字节载荷，也没有 SSE。
     */
    for (const route of routeSpecsOf(driverApp())) {
      expect({ route: idOf(route), rawBody: route.rawBody, rawResponse: route.rawResponse })
        .toEqual({ route: idOf(route), rawBody: undefined, rawResponse: undefined })
    }
  })
})
