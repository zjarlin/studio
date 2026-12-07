/**
 * `POST /iot/driver/config/validate`：驱动面板的只读配置校验。
 *
 * ## 为什么与 `/iot/ingestion/config/validate` 的用例并存
 *
 * 两条端点在冻结 Kotlin 里调的是**同一个** `DriverConfigValidator.validate()`
 * （`DriverController` 与 `ThingModelIngestionController` 各持一份引用）。
 * 实现上 TS 也只有一份（`backend/config-validation.ts`），这份用例守的是
 * **路由这一侧**：
 *
 * 1. 端点真的注册在 `/iot/driver` 上，不是只把服务写好了；
 * 2. 请求体走 `receiveJsonBody()` 的 Text 通道（`call.receive<T>()` 的判据）；
 * 3. 数字 token 的原文（`1.0` / `1e3` / 19 位）在这条路径上同样保真 ——
 *    控制器如果图省事改用 `JSON.parse`，`port: 1.0` 会在 TS 通过、在 JVM 报错。
 *
 * ## 期望值的来源
 *
 * 全部逐条打过冻结 JVM `:48098`（租户 2002，登录后带令牌）。两条端点在
 * 「通用连接 / 通用点位 / 指定能力 / 未知能力 / 顶层形状」这几组上响应逐字相同；
 * 唯一已知差异是通用点位 schema 的必填键集合（TS 双模式 vs Kotlin 单模式，见
 * `ingestion-config-validation.test.ts` 的说明），本文件不对那一组做断言。
 */
import { describe, expect, test } from 'bun:test'
import { principal } from '@zjarlin/platform-http-contract/shared'
import { LegacyHttpApplication } from '@zjarlin/system-api/backend'
import { DriverController } from '../backend/controller/driver-controller.ts'

const API_PREFIX = '/admin-api'
const ROUTE_KEY = '/iot/driver'
const BODY_SHAPE_ERROR = '请求体缺失、格式错误或 Content-Type 不受支持'

/**
 * 只造一条路由表、从不发请求的用例也用它：`DriverController` 只把连接端口存进字段，
 * 构造期不读它（`directory()` 是请求期才调用）。
 */
function application(): LegacyHttpApplication {
  const controller = new DriverController({} as never)
  return new LegacyHttpApplication({
    apiPrefix: API_PREFIX,
    contexts: {
      validate: () => undefined,
      authenticated: async () => ({
        principal: principal({ userId: 1, tenantId: '2002' }),
        visitTenantId: '2002',
        accessToken: null,
      }),
      anonymous: () => ({ principal: null, visitTenantId: null, accessToken: null }),
    },
    modules: [controller.routeApp],
  })
}

async function post(
  body: unknown,
  contentType: string | null = 'application/json',
): Promise<Record<string, unknown>> {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  const headers = contentType === null ? {} : { 'content-type': contentType }
  const response = await application().handleRequest(new Request(
    `http://host.test${API_PREFIX}${ROUTE_KEY}/config/validate`,
    { method: 'POST', headers, body: text },
  ))
  return JSON.parse(await response.text()) as Record<string, unknown>
}

describe('真实路由：POST /iot/driver/config/validate', () => {
  test('端点受保护、JSON 走文本通道，标题与分栏进接口库', () => {
    const route = new DriverController({} as never).routeApp.routes
      .find((item) => item.method === 'POST' && item.path === `${ROUTE_KEY}/config/validate`)
    expect(route).toBeDefined()
    expect(route?.anonymous).toBeUndefined()
    expect(route?.rawBody).toBeUndefined()
    expect(route?.summary).toBe('校验协议接入配置')
    expect(route?.tags).toEqual(['驱动程序'])
  })

  test('成功与失败都是 200 信封，`data` 是 `{valid, errors}`', async () => {
    expect(await post({ config: { transport: 'MQTT', endpoint: 'mqtt:tcp://a:1883' }, binding: false }))
      .toEqual({ code: 0, msg: '', data: { valid: true, errors: [] } })

    expect(await post({ capabilityKey: 'MODBUS_TCP', config: {}, binding: false }))
      .toEqual({
        code: 0,
        msg: '',
        data: { valid: false, errors: ['配置.host 不能为空', '配置.port 不能为空', '配置.unitId 不能为空'] },
      })
  })

  test('逐条收集：缺 host 与 port 类型错会同时出现，不在第一条处停止', async () => {
    expect(await post({ capabilityKey: 'MODBUS_TCP', config: { port: 'x' }, binding: false }))
      .toEqual({
        code: 0,
        msg: '',
        data: {
          valid: false,
          errors: ['配置.host 不能为空', '配置.unitId 不能为空', '配置.port 类型必须为 integer'],
        },
      })
  })

  test('未知能力键与顶层形状错误分别是 code 400 的两种文案', async () => {
    expect(await post({ capabilityKey: 'NOPE', config: {}, binding: false }))
      .toEqual({ code: 400, msg: '专有编解码能力不存在: NOPE', data: null })

    for (const [body, contentType] of [
      [{ binding: false }, 'application/json'],
      [{ config: { transport: 'MQTT' }, binding: null }, 'application/json'],
      ['{"config":{"transport":"MQTT"}', 'application/json'],
      [{ config: { transport: 'MQTT' } }, 'text/plain'],
    ] as const) {
      expect(await post(body, contentType)).toEqual({ code: 400, msg: BODY_SHAPE_ERROR, data: null })
    }
  })

  test('`integer` 按 token 原文判定：`1` / 19 位整数通过，`1.0` / `1e3` / `502.0` 报类型错', async () => {
    for (const port of ['1', '502', '9223372036854775807']) {
      expect(await post(`{"capabilityKey":"MODBUS_TCP","config":{"host":"h","port":${port},"unitId":1},"binding":false}`))
        .toEqual({ code: 0, msg: '', data: { valid: true, errors: [] } })
    }
    for (const port of ['1.0', '1e3', '502.0']) {
      expect(await post(`{"capabilityKey":"MODBUS_TCP","config":{"host":"h","port":${port},"unitId":1},"binding":false}`))
        .toEqual({
          code: 0,
          msg: '',
          data: { valid: false, errors: ['配置.port 类型必须为 integer'] },
        })
    }
  })

  test('能力键的 19 位整数与浮点 token 文案都是原文，不经 Number() 归一', async () => {
    for (const [raw, expected] of [
      ['2121000000000000009', '2121000000000000009'],
      ['1.0', '1.0'],
      ['1e3', '1e3'],
    ] as const) {
      expect(await post(`{"capabilityKey":${raw},"config":{},"binding":false}`))
        .toEqual({ code: 400, msg: `专有编解码能力不存在: ${expected}`, data: null })
    }
  })

  test('`binding` 的浮点 token 是顶层形状 400', async () => {
    for (const binding of ['1.0', '1e0', '1.5']) {
      expect(await post(`{"config":{"transport":"MQTT"},"binding":${binding}}`))
        .toEqual({ code: 400, msg: BODY_SHAPE_ERROR, data: null })
    }
  })
})
