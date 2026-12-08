/**
 * `POST /iot/driver/health-check`：驱动能力自检。
 *
 * ## 期望值的来源
 *
 * 全部逐条打过冻结 JVM `:48098`（租户 2002）。这条端点在默认部署里没有外部
 * `DriverHealthContributorSpi`，所以已知能力固定回同一份 `AVAILABLE` 结果；
 * 未知能力、空能力与带前后空格的能力都回同一条 400，数字与布尔能力键的文案
 * 使用请求 token 原文。
 *
 * ## 为什么用真实适配器而不是直接调纯函数
 *
 * 纯函数只证明「能力目录查得到」；用户实际踩到的是三件事叠加后的形状：
 * 受保护路由、`receiveJsonBody()` 的严格 JSON 通道、以及数字原文旁表。任何一环
 * 接错，`config` 缺失、顶层数组或 19 位能力键就会与 JVM 分叉。这里用
 * `LegacyHttpApplication` 走完整请求。
 */
import { describe, expect, test } from 'bun:test'
import { principal } from '@zjarlin/platform-http-contract/shared'
import { LegacyHttpApplication } from '@zjarlin/system-api/backend'
import { DriverController } from '../backend/controller/driver-controller.ts'

const API_PREFIX = '/admin-api'
const ROUTE_KEY = '/iot/driver'
const BODY_SHAPE_ERROR = '请求体缺失、格式错误或 Content-Type 不受支持'
const AVAILABLE = {
  status: 'AVAILABLE',
  message: '驱动能力已注册，未配置外部健康检查',
  details: {},
}

/**
 * 只造一条路由表、从不走库请求的用例也用它：`DriverController` 把连接端口存进
 * 字段，`health-check` 不读取它。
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
    `http://host.test${API_PREFIX}${ROUTE_KEY}/health-check`,
    { method: 'POST', headers, body: text },
  ))
  return JSON.parse(await response.text()) as Record<string, unknown>
}

describe('真实路由：POST /iot/driver/health-check', () => {
  test('端点受保护、JSON 走文本通道，标题与分栏进接口库', () => {
    const route = new DriverController({} as never).routeApp.routes
      .find((item) => item.method === 'POST' && item.path === `${ROUTE_KEY}/health-check`)
    expect(route).toBeDefined()
    expect(route?.anonymous).toBeUndefined()
    expect(route?.rawBody).toBeUndefined()
    expect(route?.rawResponse).toBeUndefined()
    expect(route?.summary).toBe('检查驱动能力健康状态')
    expect(route?.tags).toEqual(['驱动程序'])
  })

  test('已知能力固定回 `AVAILABLE`，`config` 的键存在即可', async () => {
    for (const config of [{}, null, 'x', [], { unknown: 1 }, 5, true]) {
      expect(await post({ capabilityKey: 'MODBUS_TCP', config }))
        .toEqual({ code: 0, msg: '', data: AVAILABLE })
    }
  })

  test('能力键的未知 / 空 / 空白 / 带空格都按原文进错误文案', async () => {
    for (const capabilityKey of ['NOPE', '', '   ', ' MODBUS_TCP ', 'modbus_tcp']) {
      expect(await post({ capabilityKey, config: {} }))
        .toEqual({ code: 400, msg: `专有编解码能力不存在: ${capabilityKey}`, data: null })
    }
  })

  test('数字与布尔能力键使用 token 原文，19 位整数不经 Number() 归一', async () => {
    for (const [raw, expected] of [
      ['5', '5'],
      ['1.0', '1.0'],
      ['1e3', '1e3'],
      ['2121000000000000009', '2121000000000000009'],
      ['true', 'true'],
    ] as const) {
      expect(await post(`{"capabilityKey":${raw},"config":{}}`))
        .toEqual({ code: 400, msg: `专有编解码能力不存在: ${expected}`, data: null })
    }
  })

  test('能力键缺失 / `null` / 对象 / 数组，或 `config` 键缺失都是顶层形状 400', async () => {
    for (const body of [
      '{"config":{}}',
      '{"capabilityKey":null,"config":{}}',
      '{"capabilityKey":{},"config":{}}',
      '{"capabilityKey":[],"config":{}}',
      '{"capabilityKey":"MODBUS_TCP"}',
    ]) {
      expect(await post(body)).toEqual({ code: 400, msg: BODY_SHAPE_ERROR, data: null })
    }
  })

  test('顶层数组 / `null` / 空对象、坏 JSON 与错误 Content-Type 都是顶层形状 400', async () => {
    for (const [body, contentType] of [
      ['[]', 'application/json'],
      ['null', 'application/json'],
      ['{}', 'application/json'],
      ['{"capabilityKey":"MODBUS_TCP","config":', 'application/json'],
      ['{"capabilityKey":"MODBUS_TCP","config":{}}', 'text/plain'],
      ['{"capabilityKey":"MODBUS_TCP","config":{}}', null],
      ['', 'application/json'],
    ] as const) {
      expect(await post(body, contentType)).toEqual({ code: 400, msg: BODY_SHAPE_ERROR, data: null })
    }
  })
})
