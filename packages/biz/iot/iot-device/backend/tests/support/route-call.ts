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
 * `createRoutePlugin()` 返回的是 Elysia 实例：`Request` 上挂平台鉴权后的
 * {@link ROUTE_CONTEXT} 后直接 `app.handle(request)`。旧用例仍需要三件事：
 *
 * - 成功体是业务 JSON（不是 `{code,msg,data}` 信封）；
 * - 平台错误以异常暴露给断言（`kind` / `status` 与旧协议一致）；
 * - 未命中返回 {@link NOT_HANDLED}，而不是把 Elysia 的纯文本 404 当业务结果。
 *
 * 这一层只做传输适配，不改任何业务判据；19 位数字走保真解析，不经过 JS number。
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
 * `createRoutePlugin` 的 `onError` 把未分类异常统一收敛成
 * `500 { message: '服务器内部错误' }`。内部文案不出网是有意为之，用例的判据是
 * 「没有静默回空」而不是「原始异常文案透传」。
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
  return parseJsonTextPreservingNumbers(text)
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

/** 把官方 `createRoutePlugin` 的错误信封还原成原用例认识的对象。 */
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

  if (businessCode !== undefined && status === 400) {
    return businessError(businessCode, message)
  }
  if (kind !== undefined && Object.prototype.hasOwnProperty.call(PLATFORM_ERROR_STATUS, kind)) {
    return platformError(kind as PlatformErrorKind, message)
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
