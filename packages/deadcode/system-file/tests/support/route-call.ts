import {
  NOT_HANDLED,
  ROUTE_CONTEXT,
  ROUTE_ERROR_HEADER,
  ROUTE_ORIGINAL_METHOD,
  attachClientIp,
  routeSpecsOf,
  withCallFrame,
  type AnyElysia,
  type RouteSpec,
} from '@zjarlin/platform-http/backend'
import {
  PLATFORM_ERROR_STATUS,
  platformError,
  rawRouteResponse,
  type PlatformErrorKind,
} from '@zjarlin/platform-http-contract/shared'
import { businessError } from '@zjarlin/system-api/backend'
import { jsonNumberValue, parseJsonTextPreservingNumbers } from '@zjarlin/platform-wire/backend'

/**
 * 用官方 Elysia 插件打一次路由，并把响应还原成旧 `HttpPlugin.handle()` 的语义。
 *
 * 这一层只做**传输适配**：`Request` 上挂 `ROUTE_CONTEXT`（与宿主组合根一致），
 * 纯文本 404 还原成 `NOT_HANDLED`，错误信封还原成原来的平台错误 / 业务码错误。
 */
export interface RouteCallInput<Ctx> {
  readonly method?: string | undefined
  /** 功能包自己的相对路径，可带 `/admin-api` 前缀。 */
  readonly path: string
  readonly context: Ctx
  readonly query?: string | undefined
  readonly headers?: Record<string, string> | undefined
  /** 对象会 `JSON.stringify`；字符串与 `Uint8Array` 原样发送。 */
  readonly body?: unknown
  readonly rawBody?: string | undefined
  readonly bytes?: Uint8Array | undefined
  /** `null` 表示故意不发 `Content-Type`；缺省只在有请求体时补 `application/json`。 */
  readonly contentType?: string | null | undefined
  readonly clientIp?: string | null | undefined
  readonly originalMethod?: string | undefined
}

export async function callRoute<Ctx>(
  app: AnyElysia,
  input: RouteCallInput<Ctx>,
): Promise<unknown | typeof NOT_HANDLED> {
  const path = input.path.replace(/^\/admin-api(?=\/)/, '')
  const method = input.method ?? 'GET'
  const search = input.query === undefined || input.query.length === 0 ? '' : `?${input.query}`
  const headers = new Headers(input.headers)
  const hasBody = input.bytes !== undefined || input.rawBody !== undefined || input.body !== undefined
  if (input.contentType === null) {
    headers.delete('content-type')
  } else if (input.contentType !== undefined) {
    headers.set('content-type', input.contentType)
  } else if (hasBody && !headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }

  const init: RequestInit = { method, headers }
  if (input.bytes !== undefined) {
    init.body = input.bytes as unknown as RequestInit['body']
  } else if (input.rawBody !== undefined) {
    init.body = input.rawBody
  } else if (input.body !== undefined) {
    init.body = typeof input.body === 'string' || input.body instanceof Uint8Array
      ? input.body as unknown as RequestInit['body']
      : JSON.stringify(input.body)
  }

  const request = new Request(`http://route.test${path}${search}`, init)
  const carrier = request as unknown as Record<symbol, unknown>
  carrier[ROUTE_CONTEXT] = input.context
  if (input.originalMethod !== undefined) carrier[ROUTE_ORIGINAL_METHOD] = input.originalMethod
  if (input.clientIp !== undefined) attachClientIp(request, input.clientIp)

  const response = await withCallFrame(
    { context: input.context, routeKey: routeKeyOf(app), method, path },
    () => app.handle(request),
  )
  return await unwrapResponse(app, method, path, response)
}

function routeKeyOf(app: AnyElysia): string {
  const prefix = (app as unknown as { config?: { prefix?: unknown } }).config?.prefix
  return typeof prefix === 'string' ? prefix : ''
}

async function unwrapResponse(
  app: AnyElysia,
  method: string,
  path: string,
  response: Response,
): Promise<unknown | typeof NOT_HANDLED> {
  const spec = matchedSpecOf(app, method, path)
  // 二进制 / SSE 端点：4xx 里只有 `404` 与 JSON 错误信封不能原样交回。
  // 416 / 304 是**真正的原样响应**，不能因为状态码就当成错误。
  if (spec?.rawResponse === true && response.status !== 404
    && response.headers.get(ROUTE_ERROR_HEADER) !== '1'
    && !(response.status >= 400
      && (response.headers.get('content-type') ?? '').includes('json'))) {
    return rawRouteResponse(response)
  }

  const text = await response.text()
  if (isRouteMiss(response, text)) return NOT_HANDLED
  if (response.status >= 400) throw errorOf(response.status, text)
  return text.length === 0 ? null : parseJsonTextPreservingNumbers(text)
}

function matchedSpecOf(app: AnyElysia, method: string, path: string): RouteSpec | undefined {
  const segments = path.split('/')
  return routeSpecsOf(app).find((spec) => {
    if (spec.method.toUpperCase() !== method.toUpperCase()) return false
    const pattern = spec.path.split('/')
    return pattern.length === segments.length
      && pattern.every((segment, index) => segment.startsWith(':') || segment === segments[index])
  })
}

/** Elysia 的路由未命中是纯文本 `NOT_FOUND`；JSON 404 是业务错误，不能吞。 */
function isRouteMiss(response: Response, text: string): boolean {
  if (response.status !== 404) return false
  const contentType = response.headers.get('content-type') ?? ''
  return !contentType.includes('json') && text.trim() === 'NOT_FOUND'
}

function errorOf(status: number, text: string): Error {
  const payload = parseJsonTextPreservingNumbers(text)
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
  const businessCode = jsonNumberValue(record?.code)

  if (kind !== undefined && Object.prototype.hasOwnProperty.call(PLATFORM_ERROR_STATUS, kind)) {
    return platformError(kind as PlatformErrorKind, message)
  }
  if (businessCode !== undefined) return businessError(businessCode, message)
  if (status === 400) return platformError('validation', message)
  if (status === 401) return platformError('authentication', message)
  if (status === 403) return platformError('authorization', message)
  if (status === 404) return platformError('notFound', message)
  if (status === 409) return platformError('conflict', message)

  return Object.assign(new Error(message), { kind: kind ?? 'unknown', status })
}
