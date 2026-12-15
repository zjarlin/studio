import {
  NOT_HANDLED,
  ROUTE_CONTEXT,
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
  type HttpContext,
  type PlatformErrorKind,
} from '@zjarlin/platform-http-contract/shared'
import { businessError } from '@zjarlin/system-api/backend'
import { jsonNumberValue, parseJsonTextPreservingNumbers } from '@zjarlin/platform-wire/backend'

/**
 * 用官方 Elysia 插件打一次认证路由，并把响应还原成旧 `HttpPlugin.handle()` 的语义。
 *
 * 这一层只做**传输适配**，不改业务判据：
 *
 * - `Request` 上挂 `ROUTE_CONTEXT`，与宿主组合根交给插件的方式一致；
 * - 用 `withCallFrame()` 建流程上下文 —— 认证路由里的 `requireCurrentPrincipal()`
 *   与鉴权切面都从 `AsyncLocalStorage` 取登录态，少了这一层会得到 401；
 * - URL 去掉可选的 `/admin-api` 前缀（Elysia 实例只带功能包自己的 `routeKey`）；
 * - `clientIp` 走 `attachClientIp()`，与监听器交给 `handleRequest(request, clientIp)` 同一条通道；
 * - 纯文本 404（Elysia 的路由未命中）还原成 {@link NOT_HANDLED}；
 * - 错误信封还原成抛出的平台错误 / 业务码错误，供原有用例继续用
 *   `isPlatformError` / `ROUTE_BUSINESS_CODE` 断言；
 * - 声明了 `rawResponse` 的路由把真 `Response` 包回 `rawRouteResponse()`。
 */
export interface RouteCallInput {
  readonly method?: string | undefined
  /** 功能包自己的相对路径，可带 `/admin-api` 前缀。 */
  readonly path: string
  readonly context: HttpContext
  readonly query?: string | undefined
  /** 未解析的请求体原文：判据由处理器自己复刻。 */
  readonly rawBody?: string | undefined
  /** `undefined` 表示不带这个头；与旧用例「显式控制 Content-Type」同义。 */
  readonly contentType?: string | null | undefined
  /** 监听器给的套接字对端地址；缺省不挂，处理器拿到空串。 */
  readonly clientIp?: string | null | undefined
}

export async function callRoute(
  app: AnyElysia,
  input: RouteCallInput,
): Promise<unknown | typeof NOT_HANDLED> {
  const path = input.path.replace(/^\/admin-api(?=\/)/, '')
  const search = input.query === undefined ? '' : `?${input.query}`
  const method = input.method ?? 'GET'
  const headers = new Headers()
  if (input.contentType !== undefined && input.contentType !== null) {
    headers.set('content-type', input.contentType)
  }

  const init: RequestInit = { method, headers }
  if (input.rawBody !== undefined) init.body = input.rawBody

  const request = new Request(`http://route.test${path}${search}`, init)
  ;(request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] = input.context
  if (input.clientIp !== undefined) attachClientIp(request, input.clientIp)

  const response = await withCallFrame(
    {
      context: input.context,
      routeKey: routeKeyOf(app, method, path),
      method,
      path,
    },
    () => app.handle(request),
  )
  return await unwrapResponse(app, method, path, response)
}

/** 路由模块键只用于日志 / 诊断；从命中的 spec 里取前缀，取不到回空串。 */
function routeKeyOf(app: AnyElysia, method: string, path: string): string {
  const spec = matchedSpecOf(app, method, path)
  if (spec === undefined) return ''
  const segments = spec.path.split('/').filter((segment) => segment.length > 0)
  return segments.length === 0 ? '' : `/${segments[0]}`
}

/** Elysia 的路由未命中是纯文本 `NOT_FOUND`；JSON 404 是业务错误，不能吞。 */
function isRouteMiss(response: Response, text: string): boolean {
  if (response.status !== 404) return false
  const contentType = response.headers.get('content-type') ?? ''
  return !contentType.includes('json') && text.trim() === 'NOT_FOUND'
}

async function unwrapResponse(
  app: AnyElysia,
  method: string,
  path: string,
  response: Response,
): Promise<unknown | typeof NOT_HANDLED> {
  const spec = matchedSpecOf(app, method, path)
  if (spec?.rawResponse === true && response.status < 400) {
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

/** 把 `createRoutePlugin` 的错误信封还原成原用例认识的对象。 */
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
  if (businessCode !== undefined && status === 400) {
    return businessError(businessCode, message)
  }
  if (status === 400) return platformError('validation', message)
  if (status === 401) return platformError('authentication', message)
  if (status === 403) return platformError('authorization', message)
  if (status === 404) return platformError('notFound', message)
  if (status === 409) return platformError('conflict', message)

  return Object.assign(new Error(message), {
    kind: kind ?? 'unknown',
    status,
  })
}
