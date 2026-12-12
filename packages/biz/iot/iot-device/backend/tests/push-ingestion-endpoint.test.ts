import { describe, expect, test } from 'bun:test'
import { LegacyHttpApplication, failureEnvelope, successEnvelope } from '@zjarlin/system-api/backend'
import {
  PushIngestionController,
  PushIngestionRoutes,
} from '../controller/push-ingestion-controller.ts'
import type { PushIngestionResult, PushIngestionService } from '../runtime/push-ingestion-service.ts'

/**
 * `POST /iot/thing-ingestion/ingest` 的**真实路由**契约：匿名标注、原始体通道、
 * 成功信封与错误信封。
 *
 * 为什么必须经过 `LegacyHttpApplication` 而不是只调 `defineHttpPlugin` 的处理器：
 * 这条端点有三处判据都只在适配器那一层才成立 ——
 *
 * 1. `detail.anonymous === true` 决定它走 `anonymous()`。少了它，网关没有平台
 *    登录态，请求会先被 401 拦住，报文根本到不了解码器；
 * 2. `detail.rawBody === true` 决定原文字节被挂到 `RAW_BODY` 符号上。少了它
 *    `rawBody` 恒为 `""`，症状是每一条回调都报「请求体缺失」，而路由本身正常注册；
 * 3. 错误信封由 `errorResponse()` 统一生成：`platformError('validation')` 必须是
 *    HTTP 200 + `code:400`（旧 JVM 的 `StatusPages`  semantics），普通错误才是
 *    `code:500`。只看处理器返回值两种都「抛了个错」，分不出对错。
 */
const ROUTE_KEY = '/iot/thing-ingestion'
const API_PREFIX = '/admin-api'
const BODY_SHAPE_ERROR = '请求体缺失、格式错误或 Content-Type 不受支持'

const BODY = JSON.stringify({
  sourceNodeKey: 'device-1',
  channel: 'devices/11/report',
  payload: '{"points":[]}',
  attributes: { receivedAt: '2026-01-01T00:00:00Z' },
})

/** 只记录调用的假服务：端点层测的是「请求体怎么进来、结果怎么出去」。 */
function fakeService(result?: PushIngestionResult): {
  readonly service: PushIngestionService
  readonly calls: { readonly sourceNodeKey: string; readonly channel: string }[]
} {
  const calls: { readonly sourceNodeKey: string; readonly channel: string }[] = []
  const service = {
    async ingest(request: { readonly sourceNodeKey: string; readonly channel: string }): Promise<PushIngestionResult> {
      calls.push({ sourceNodeKey: request.sourceNodeKey, channel: request.channel })
      return result ?? { accepted: 1, ignored: 0, events: [] }
    },
  }
  return { service: service as unknown as PushIngestionService, calls }
}

/** 与生产宿主同一条装配路径：一个匿名路由模块 + 一个请求上下文解析器。 */
function application(service: PushIngestionService): LegacyHttpApplication {
  const routes = new PushIngestionRoutes(service)
  const controller = new PushIngestionController(routes)
  return new LegacyHttpApplication({
    apiPrefix: API_PREFIX,
    contexts: {
      validate: () => undefined,
      // 匿名路由**不该**走到这里：走到就说明 `detail.anonymous` 没被适配器读到。
      authenticated: async () => {
        throw new Error('匿名端点不应要求登录态')
      },
      anonymous: () => ({ principal: null, visitTenantId: null, accessToken: null }),
    },
    modules: [controller.routeApp],
  })
}

/** 信封断言用：把强类型的 `LegacyEnvelope<T>` 收成响应解析出的普通对象。 */
function envelopeOf(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>
}

async function send(
  runtime: LegacyHttpApplication,
  body: string,
  contentType: string | null = 'application/json',
): Promise<{ status: number; body: Record<string, unknown> }> {
  const headers = contentType === null ? {} : { 'content-type': contentType }
  const response = await runtime.handleRequest(new Request(
    `http://host.test${API_PREFIX}${ROUTE_KEY}/ingest`,
    { method: 'POST', headers, body },
  ))
  const text = await response.text()
  return { status: response.status, body: text === '' ? {} : JSON.parse(text) as Record<string, unknown> }
}

describe('POST /iot/thing-ingestion/ingest', () => {
  test('端点匿名且**不**声明 rawBody：JSON 端点走文本通道', () => {
    // `rawBody: true` 在 platform-http 里表示「二进制请求体」：声明之后
    // 文本通道的 `rawBody` 恒为 `""`，`receiveJsonBody()` 会对每条回调报
    // 「请求体缺失」。这个断言与本文件末尾「载荷原样到达服务」互为判据 ——
    // 一个守声明，一个守运行时，两处一起红才算真坏了。
    const routes = new PushIngestionRoutes(fakeService().service)
    const spec = routes.routeApp.routes.find((item) => item.path === `${ROUTE_KEY}/ingest`)
    expect(spec?.method).toBe('POST')
    expect(spec?.anonymous).toBe(true)
    expect(spec?.rawBody).toBeUndefined()
  })

  test('成功：HTTP 200 + `{code:0,msg:"",data}`，载荷原样交给服务', async () => {
    const { service, calls } = fakeService({
      accepted: 1,
      ignored: 0,
      events: [{ eventType: 'PROPERTY_REPORTED', thingIdentifier: 'p-1', accepted: true }],
    })
    const { status, body } = await send(application(service), BODY)
    expect(status).toBe(200)
    // 键序也是契约：旧 JVM `CommonResult` 是 code → msg → data。
    expect(Object.keys(body)).toEqual(['code', 'msg', 'data'])
    expect(body).toEqual(envelopeOf(successEnvelope({
      accepted: 1,
      ignored: 0,
      events: [{ eventType: 'PROPERTY_REPORTED', thingIdentifier: 'p-1', accepted: true }],
    })))
    // 这条断言是 `detail.rawBody` 的判据：漏了它服务只会看到空串。
    expect(calls).toEqual([{ sourceNodeKey: 'device-1', channel: 'devices/11/report' }])
  })

  test('缺字段 / 类型不对 / 非字符串 attributes → 200 + code 400（与 Kotlin 数据类反序列化同文案）', async () => {
    const cases = [
      JSON.stringify({ channel: 't', payload: 'x' }),
      JSON.stringify({ sourceNodeKey: 1, channel: 't', payload: 'x' }),
      JSON.stringify({ sourceNodeKey: 'd', channel: 't', payload: 'x', attributes: { a: 1 } }),
      JSON.stringify({ sourceNodeKey: 'd', channel: 't', payload: 'x', payloadEncoding: 'hex' }),
    ] as const
    for (const body of cases) {
      const { service, calls } = fakeService()
      const response = await send(application(service), body)
      expect(response.status).toBe(200)
      expect(response.body).toEqual(envelopeOf(failureEnvelope(400, BODY_SHAPE_ERROR)))
      expect(calls).toHaveLength(0)
    }
  })

  test('Content-Type 不是 application/json → 200 + code 400，且不进服务', async () => {
    const { service, calls } = fakeService()
    const response = await send(application(service), BODY, 'text/plain')
    expect(response.status).toBe(200)
    expect(response.body).toEqual(envelopeOf(failureEnvelope(400, BODY_SHAPE_ERROR)))
    expect(calls).toHaveLength(0)
  })

  test('缺设备：服务抛 platformError(validation) → 200 + code 400（不是 500）', async () => {
    const service = {
      async ingest(): Promise<PushIngestionResult> {
        const error = new Error('未找到上报设备: missing')
        throw Object.assign(error, { kind: 'validation', status: 400 })
      },
    }
    const response = await send(application(service as unknown as PushIngestionService), BODY)
    expect(response.status).toBe(200)
    expect(response.body).toEqual(envelopeOf(failureEnvelope(400, '未找到上报设备: missing')))
  })

  test('普通错误仍是 500「服务器内部错误」', async () => {
    const service = {
      async ingest(): Promise<PushIngestionResult> {
        throw new Error('数据库连接失败')
      },
    }
    const response = await send(application(service as unknown as PushIngestionService), BODY)
    expect(response.status).toBe(200)
    expect(response.body).toEqual(envelopeOf(failureEnvelope(500, '服务器内部错误')))
  })
})
