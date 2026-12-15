import { expect } from 'bun:test'
import {
  NOT_HANDLED,
  ROUTE_CONTEXT,
  routeSpecsOf,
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
 * 这一层只做**传输适配**，不改业务判据：
 *
 * - `Request` 上挂 `ROUTE_CONTEXT`，与宿主组合根交给插件的方式一致；
 * - URL 去掉可选的 `/admin-api` 前缀（Elysia 实例只带功能包自己的 `routeKey`）；
 * - 纯文本 404（Elysia 的路由未命中）还原成 {@link NOT_HANDLED}；
 * - 错误信封还原成抛出的平台错误 / 业务码错误，供原有用例继续用
 *   `isPlatformError` / `isBusinessError` 断言；
 * - 声明了 `rawResponse` 的路由把真 `Response` 包回 `rawRouteResponse()`，
 *   与旧 `HttpPlugin.handle()` 的返回形状一致，字节端点用例不必改断言。
 */
export interface RouteCallInput<Ctx> {
  readonly method?: string
  readonly path: string
  readonly context: Ctx
  readonly query?: string
  readonly body?: unknown
  readonly rawBody?: string
  readonly bytes?: Uint8Array
  /** `null` 表示故意不发 `Content-Type`；缺省发 `application/json`。 */
  readonly contentType?: string | null
}

export async function callRoute<Ctx>(
  app: AnyElysia,
  input: RouteCallInput<Ctx>,
): Promise<unknown | typeof NOT_HANDLED> {
  const path = input.path.replace(/^\/admin-api(?=\/)/, '')
  const search = input.query === undefined ? '' : `?${input.query}`
  const headers = new Headers()
  const contentType = input.contentType === undefined ? 'application/json' : input.contentType
  if (contentType !== null) headers.set('content-type', contentType)

  const init: RequestInit = { method: input.method ?? 'GET', headers }
  if (input.bytes !== undefined) {
    init.body = input.bytes as unknown as RequestInit['body']
  } else if (input.rawBody !== undefined) {
    init.body = input.rawBody
  } else if (input.body !== undefined) {
    init.body = JSON.stringify(input.body)
  }

  const request = new Request(`http://route.test${path}${search}`, init)
  ;(request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] = input.context
  const response = await app.handle(request)
  return await unwrapResponse(app, input.method ?? 'GET', path, response)
}

/**
 * 「装配缺失」类事故的现行 HTTP 契约。
 *
 * `createRoutePlugin` 的 `onError` 把**未分类**异常统一收敛成
 * `500 { message: '服务器内部错误' }`，这是有意为之：内部异常文案不直接出网。
 * 旧 `defineHttpPlugin.handle()` 会把原始 Error 漏给调用方，所以早先的用例能断言
 * 「菜单通用 CRUD 写侧未装配」这类具体文案。迁移到官方 Elysia 后断言改看
 * **状态码与非空错误**——判据仍是「没有静默回空」，只是不再要求内部文案出网。
 */
export function expectInternalRouteError(error: unknown): void {
  expect(error).toBeInstanceOf(Error)
  expect((error as { readonly status?: number }).status).toBe(500)
  expect((error as Error).message).toBe('服务器内部错误')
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

/** 把 `officialError` / `createRoutePlugin` 的错误信封还原成原用例认识的对象。 */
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
