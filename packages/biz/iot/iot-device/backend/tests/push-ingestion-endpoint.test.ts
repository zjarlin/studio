import { describe, expect, test } from 'bun:test'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { ROUTE_CONTEXT, routeSpecsOf, type AnyElysia } from '@zjarlin/platform-http/backend'
import {
  PushIngestionController,
  PushIngestionRoutes,
} from '../controller/push-ingestion-controller.ts'
import type { PushIngestionResult, PushIngestionService } from '../runtime/push-ingestion-service.ts'

/**
 * `POST /iot/thing-ingestion/ingest` 的**真实路由**契约：匿名标注、原始体通道、
 * 成功业务体与平台错误体。
 *
 * 为什么必须经过官方 Elysia 插件而不是只调处理器：
 * 这条端点有三处判据都只在适配器那一层才成立 ——
 *
 * 1. `detail.anonymous === true` 决定它走 `anonymous()`。少了它，网关没有平台
 *    登录态，请求会先被 401 拦住，报文根本到不了解码器；
 * 2. `detail.rawBody === true` 决定原文字节被挂到 `RAW_BODY` 符号上。少了它
 *    `rawBody` 恒为 `""`，症状是每一条回调都报「请求体缺失」，而路由本身正常注册；
 * 3. 错误收敛由 `createRoutePlugin()` 统一完成：`platformError('validation')` 是
 *    HTTP 400 + `kind:'validation'`，普通错误才是 HTTP 500 `服务器内部错误`。
 *    只看处理器返回值两种都「抛了个错」，分不出对错。
 */
const ROUTE_KEY = '/iot/thing-ingestion'
const BODY_SHAPE_ERROR = '请求体缺失、格式错误或 Content-Type 不受支持'

const ANONYMOUS_CONTEXT: HttpContext = {
  principal: null,
  visitTenantId: null,
  accessToken: null,
}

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

/** 与生产宿主同一条装配路径：一个匿名路由模块。 */
function application(service: PushIngestionService): AnyElysia {
  const routes = new PushIngestionRoutes(service)
  const controller = new PushIngestionController(routes)
  return controller.routeApp
}

/** 平台错误体只保留跨适配器稳定的三件事：HTTP 状态、类别与文案。 */
function failureOf(response: {
  readonly status: number
  readonly body: unknown
}): { readonly status: number; readonly kind?: string; readonly message: string } {
  const record = response.body !== null && typeof response.body === 'object' && !Array.isArray(response.body)
    ? response.body as Record<string, unknown>
    : {}
  const kind = typeof record.kind === 'string' ? record.kind : undefined
  const message = typeof record.message === 'string' ? record.message : ''
  return kind === undefined ? { status: response.status, message } : { status: response.status, kind, message }
}

async function send(
  runtime: AnyElysia,
  body: string,
  contentType: string | null = 'application/json',
): Promise<{ status: number; body: unknown; text: string }> {
  const headers = contentType === null ? {} : { 'content-type': contentType }
  const request = new Request(
    `http://host.test${ROUTE_KEY}/ingest`,
    { method: 'POST', headers, body },
  )
  ;(request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] = ANONYMOUS_CONTEXT
  const response = await runtime.handle(request)
  const text = await response.text()
  return { status: response.status, body: text === '' ? {} : JSON.parse(text) as unknown, text }
}

describe('POST /iot/thing-ingestion/ingest', () => {
  test('端点匿名且**不**声明 rawBody：JSON 端点走文本通道', () => {
    // `rawBody: true` 在 platform-http 里表示「二进制请求体」：声明之后
    // 文本通道的 `rawBody` 恒为 `""`，`receiveJsonBody()` 会对每条回调报
    // 「请求体缺失」。这个断言与本文件末尾「载荷原样到达服务」互为判据 ——
    // 一个守声明，一个守运行时，两处一起红才算真坏了。
    const routes = new PushIngestionRoutes(fakeService().service)
    const spec = routeSpecsOf(routes.routeApp).find((item) => item.path === `${ROUTE_KEY}/ingest`)
    expect(spec?.method).toBe('POST')
    expect(spec?.anonymous).toBe(true)
    expect(spec?.rawBody).toBeUndefined()
  })

  test('成功：HTTP 200 + 业务体 `{accepted,ignored,events}`，载荷原样交给服务', async () => {
    const { service, calls } = fakeService({
      accepted: 1,
      ignored: 0,
      events: [{ eventType: 'PROPERTY_REPORTED', thingIdentifier: 'p-1', accepted: true }],
    })
    const { status, body } = await send(application(service), BODY)
    expect(status).toBe(200)
    // 组合层不再套 `{code,msg,data}`：成功体直接是服务返回的业务对象。
    expect(Object.keys(body as Record<string, unknown>)).toEqual(['accepted', 'ignored', 'events'])
    expect(body).toEqual({
      accepted: 1,
      ignored: 0,
      events: [{ eventType: 'PROPERTY_REPORTED', thingIdentifier: 'p-1', accepted: true }],
    })
    // 这条断言是 `detail.rawBody` 的判据：漏了它服务只会看到空串。
    expect(calls).toEqual([{ sourceNodeKey: 'device-1', channel: 'devices/11/report' }])
  })

  test('缺字段 / 类型不对 / 非字符串 attributes → 400 平台 validation（与 Kotlin 数据类反序列化同文案）', async () => {
    const cases = [
      JSON.stringify({ channel: 't', payload: 'x' }),
      JSON.stringify({ sourceNodeKey: 1, channel: 't', payload: 'x' }),
      JSON.stringify({ sourceNodeKey: 'd', channel: 't', payload: 'x', attributes: { a: 1 } }),
      JSON.stringify({ sourceNodeKey: 'd', channel: 't', payload: 'x', payloadEncoding: 'hex' }),
    ] as const
    for (const body of cases) {
      const { service, calls } = fakeService()
      const response = await send(application(service), body)
      expect(failureOf(response)).toEqual({ status: 400, kind: 'validation', message: BODY_SHAPE_ERROR })
      expect(calls).toHaveLength(0)
    }
  })

  test('Content-Type 不是 application/json → 400 平台 validation，且不进服务', async () => {
    const { service, calls } = fakeService()
    const response = await send(application(service), BODY, 'text/plain')
    expect(failureOf(response)).toEqual({ status: 400, kind: 'validation', message: BODY_SHAPE_ERROR })
    expect(calls).toHaveLength(0)
  })

  test('缺设备：服务抛 platformError(validation) → 400（不是 500）', async () => {
    const service = {
      async ingest(): Promise<PushIngestionResult> {
        const error = new Error('未找到上报设备: missing')
        throw Object.assign(error, { kind: 'validation', status: 400 })
      },
    }
    const response = await send(application(service as unknown as PushIngestionService), BODY)
    expect(failureOf(response)).toEqual({ status: 400, kind: 'validation', message: '未找到上报设备: missing' })
  })

  test('普通错误仍是 500「服务器内部错误」', async () => {
    const service = {
      async ingest(): Promise<PushIngestionResult> {
        throw new Error('数据库连接失败')
      },
    }
    const response = await send(application(service as unknown as PushIngestionService), BODY)
    expect(failureOf(response)).toEqual({ status: 500, message: '服务器内部错误' })
  })
})
