/**
 * `/file-preview/**` 六条端点的**协议**契约。
 *
 * 服务层是记录实现（不碰库）：这一份要证明的是「HTTP 怎么翻成语义」——
 * 端点命中、身份只从上下文取、请求体里的 `tenantId` / `userId` 被忽略、
 * 参数缺失给出固定文案。落库语义由 `history-store.test.ts` 在真 sql.js 上守。
 *
 * 分开的理由与 `system-file` 一致：改 SQL 时这一份不必跟着变，反过来改路由
 * 也不必动真库，两份红的时候能立刻看出是哪一层。
 */
import { describe, expect, test } from 'bun:test'
import { isPlatformError, platformError, type HttpContext } from '@zjarlin/platform-http/shared'
import {
  NOT_HANDLED,
  ROUTE_CONTEXT,
  routeSpecsOf,
  type AnyElysia,
} from '@zjarlin/platform-http/backend'
import { filePreviewHttpPlugin } from '../backend/route.ts'
import type { PreviewService } from '../backend/service/preview-service.ts'
import type {
  PreviewCapabilities,
  PreviewHistoryContent,
  PreviewHistoryEntry,
  PreviewHistorySave,
} from '../shared/models.ts'

interface CallInit {
  readonly method?: string
  readonly headers?: Record<string, string>
  readonly body?: string
  readonly query?: string
  readonly context?: Record<string, unknown>
}

/** 用例里的登录主体（路由层只判「有没有」）。 */
// 租户号是 bigint 的十进制字符串；写成数字会在类型层与 `RouteHttpContext` 冲突。
const AUTHORIZED = { principal: { userId: 1, tenantId: '2002' }, visitTenantId: '2002', accessToken: 't' }
const JSON_HEADERS = { 'content-type': 'application/json' }

/**
 * 记录型服务：只证明「协议怎么翻成调用」，不碰库。
 *
 * 每个方法都把**收到的实参**记下来，断言里直接看「租户 / 用户是不是从上下文来的」。
 */
class RecordingService {
  readonly calls: string[] = []
  readonly saved: { tenantId: string; userId: string; input: PreviewHistorySave }[] = []
  readonly opened: { tenantId: string; userId: string; id: string }[] = []
  readonly removed: { tenantId: string; userId: string; id: string }[] = []
  readonly cleared: { tenantId: string; userId: string }[] = []
  readonly detected: string[] = []

  capabilities(): PreviewCapabilities {
    this.calls.push('capabilities')
    return { formats: [], maxInlineBytes: 123 }
  }

  detect(name: string) {
    this.calls.push('detect')
    this.detected.push(name)
    return 'pdf' as const
  }

  async list(tenantId: string, userId: string): Promise<PreviewHistoryEntry[]> {
    this.calls.push('list')
    return [{ id: 'x', name: `t${tenantId}u${userId}`, mime: 'text/plain', size: 1, openedAt: 1 }]
  }

  async save(tenantId: string, userId: string, input: PreviewHistorySave): Promise<{ id: string }> {
    this.calls.push('save')
    this.saved.push({ tenantId, userId, input })
    return { id: 'saved' }
  }

  async open(tenantId: string, userId: string, id: string): Promise<PreviewHistoryContent> {
    this.calls.push('open')
    this.opened.push({ tenantId, userId, id })
    return { id, name: 'a.txt', mime: 'text/plain', content: 'QQ==' }
  }

  async remove(tenantId: string, userId: string, id: string): Promise<void> {
    this.calls.push('remove')
    this.removed.push({ tenantId, userId, id })
  }

  async clear(tenantId: string, userId: string): Promise<void> {
    this.calls.push('clear')
    this.cleared.push({ tenantId, userId })
  }
}

/** 服务契约是**结构**的：路由只调上面这几个方法，不需要构造真的 `PreviewService`。 */
function app(service: RecordingService): AnyElysia {
  return filePreviewHttpPlugin(service as unknown as PreviewService)
}

/**
 * 打一次真实 Elysia 路由。
 *
 * `createRoutePlugin` 返回的是官方实例，处理器从挂在 `Request` 上的
 * {@link ROUTE_CONTEXT} 取身份；错误由插件自己的 `onError` 写成
 * `{ message, msg, kind }` + 真实 HTTP 状态。这里只做传输适配：
 * 原生 404（纯文本 `NOT_FOUND`）还原成 {@link NOT_HANDLED}，
 * 4xx/5xx 还原成带 `kind` 的平台错误。
 */
async function call(route: AnyElysia, path: string, init: CallInit = {}): Promise<unknown> {
  const query = init.query ?? ''
  const request = new Request(`http://route.test${path}${query === '' ? '' : `?${query}`}`, {
    method: init.method ?? 'GET',
    ...(init.headers === undefined ? {} : { headers: init.headers }),
    ...(init.body === undefined ? {} : { body: init.body }),
  })
  // 缺省给登录主体：`createRoutePlugin` 的非匿名路由由切面判「有没有主体」。
  // 需要匿名上下文的分支自己显式传 `context: {}`。
  ;(request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] =
    init.context ?? AUTHORIZED

  const response = await route.handle(request)
  const text = await response.text()
  if (isRouteMiss(response, text)) return NOT_HANDLED
  if (response.status >= 400) throw errorOf(response.status, text)
  if (text.length === 0) return null
  return JSON.parse(text) as unknown
}

/** Elysia 的路由未命中是纯文本 `NOT_FOUND`；JSON 404 是业务错误，不能吞。 */
function isRouteMiss(response: Response, text: string): boolean {
  if (response.status !== 404) return false
  const contentType = response.headers.get('content-type') ?? ''
  return !contentType.includes('json') && text.trim() === 'NOT_FOUND'
}

/** 把插件的错误信封还原成平台错误；缺 `kind` 时按状态码归类。 */
function errorOf(status: number, text: string): Error {
  let payload: unknown = text
  try {
    payload = JSON.parse(text) as unknown
  } catch {
    // 非 JSON 错误正文保留原串，下面按状态码归类。
  }
  const record = payload !== null && typeof payload === 'object' && !Array.isArray(payload)
    ? payload as Record<string, unknown>
    : undefined
  const message = typeof record?.message === 'string'
    ? record.message
    : typeof record?.msg === 'string'
      ? record.msg
      : typeof payload === 'string' && payload.length > 0
        ? payload
        : `HTTP ${status}`
  const kind = typeof record?.kind === 'string' ? record.kind : undefined
  if (kind !== undefined) {
    return Object.assign(new Error(message), { kind, status })
  }
  if (status === 400) return platformError('validation', message)
  if (status === 401) return Object.assign(platformError('authentication', message), { status })
  if (status === 403) return platformError('authorization', message)
  if (status === 404) return platformError('notFound', message)
  if (status === 409) return platformError('conflict', message)
  return Object.assign(new Error(message), { kind: 'unknown', status })
}

async function failureOf(run: Promise<unknown>): Promise<{ kind: string; status: number; message: string }> {
  const caught = await run.catch((error: unknown) => error)
  if (!isPlatformError(caught)) throw new Error(`期待平台错误，实际是：${String(caught)}`)
  return { kind: caught.kind, status: caught.status, message: caught.message }
}

describe('端点表', () => {
  test('六条路由，路径与方法逐条对齐', () => {
    const routes = routeSpecsOf(app(new RecordingService())).map((route) => `${route.method} ${route.path}`)
    expect(routes).toEqual([
      'GET /file-preview/formats',
      'POST /file-preview/detect',
      'GET /file-preview/history',
      'POST /file-preview/history',
      'DELETE /file-preview/history',
      'POST /file-preview/history/open',
      'DELETE /file-preview/history/all',
    ])
  })
})

describe('GET /formats', () => {
  test('返回格式表与内联上限', async () => {
    const service = new RecordingService()
    expect(await call(app(service), '/file-preview/formats')).toEqual({ formats: [], maxInlineBytes: 123 })
    expect(service.calls).toEqual(['capabilities'])
  })
})

describe('POST /detect', () => {
  test('回显文件名并给出渲染器', async () => {
    const service = new RecordingService()
    const result = await call(app(service), '/file-preview/detect', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ filename: 'a/b/robot.STL' }),
    })
    expect(result).toEqual({ filename: 'a/b/robot.STL', renderer: 'pdf' })
    expect(service.detected).toEqual(['a/b/robot.STL'])
  })

  test('filename 不是字符串时按空串判（不抛）', async () => {
    const service = new RecordingService()
    const result = await call(app(service), '/file-preview/detect', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ filename: 42 }),
    })
    expect(result).toEqual({ filename: '', renderer: 'pdf' })
    expect(service.detected).toEqual([''])
  })

  test('缺 content-type 时按平台判据给 400（不把无体当空对象）', async () => {
    const failure = await failureOf(
      call(app(new RecordingService()), '/file-preview/detect', { method: 'POST', body: '{"filename":"a"}' }),
    )
    expect(failure.status).toBe(400)
  })
})

describe('GET /history', () => {
  test('租户与用户只从上下文取', async () => {
    const service = new RecordingService()
    const rows = (await call(app(service), '/file-preview/history')) as PreviewHistoryEntry[]
    expect(rows[0]?.name).toBe('t2002u1')
  })

  test('匿名上下文 → 401（不触服务）', async () => {
    const service = new RecordingService()
    const failure = await failureOf(call(app(service), '/file-preview/history', { context: {} }))
    expect(failure.kind).toBe('authentication')
    expect(failure.status).toBe(401)
    expect(service.calls).toEqual([])
  })
})

describe('POST /history', () => {
  test('请求体里的 tenantId / userId 被忽略', async () => {
    const service = new RecordingService()
    const result = await call(app(service), '/file-preview/history', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        name: 'a.txt',
        mime: 'text/plain',
        content: 'QQ==',
        tenantId: '9999',
        userId: '666',
      }),
    })
    expect(result).toEqual({ id: 'saved' })
    expect(service.saved).toHaveLength(1)
    expect(service.saved[0]?.tenantId).toBe('2002')
    expect(service.saved[0]?.userId).toBe('1')
    expect(service.saved[0]?.input.name).toBe('a.txt')
  })

  test('匿名上下文 → 401（即使请求体带了身份）', async () => {
    const service = new RecordingService()
    const failure = await failureOf(
      call(app(service), '/file-preview/history', {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ name: 'a.txt', mime: '', content: '', tenantId: '9', userId: '6' }),
        context: {},
      }),
    )
    expect(failure.status).toBe(401)
    expect(service.saved).toHaveLength(0)
  })
})

describe('POST /history/open', () => {
  test('按查询体里的 id 取正文', async () => {
    const service = new RecordingService()
    const result = await call(app(service), '/file-preview/history/open', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ id: 'abc' }),
    })
    expect(result).toEqual({ id: 'abc', name: 'a.txt', mime: 'text/plain', content: 'QQ==' })
    expect(service.opened).toEqual([{ tenantId: '2002', userId: '1', id: 'abc' }])
  })

  test('id 缺失 → 空串透传给服务（文案由服务给，路由不造第二份）', async () => {
    const service = new RecordingService()
    await call(app(service), '/file-preview/history/open', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({}),
    })
    expect(service.opened[0]?.id).toBe('')
  })
})

describe('DELETE /history', () => {
  test('id 从查询串取', async () => {
    const service = new RecordingService()
    expect(
      await call(app(service), '/file-preview/history', { method: 'DELETE', query: 'id=abc' }),
    ).toBe(true)
    expect(service.removed).toEqual([{ tenantId: '2002', userId: '1', id: 'abc' }])
  })

  test('缺 id 时传空串（服务的校验文案是唯一一份）', async () => {
    const service = new RecordingService()
    await call(app(service), '/file-preview/history', { method: 'DELETE' })
    expect(service.removed[0]?.id).toBe('')
  })
})

describe('DELETE /history/all', () => {
  test('清空当前用户', async () => {
    const service = new RecordingService()
    expect(await call(app(service), '/file-preview/history/all', { method: 'DELETE' })).toBe(true)
    expect(service.cleared).toEqual([{ tenantId: '2002', userId: '1' }])
  })
})

describe('未命中的路径', () => {
  test('同一 routeKey 之外的路径回 NOT_HANDLED（适配器继续试下一个模块）', async () => {
    const result = await call(app(new RecordingService()), '/file-preview/unknown')
    expect(result).toBe(NOT_HANDLED)
  })
})
