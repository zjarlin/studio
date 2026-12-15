import {
  NOT_HANDLED,
  ROUTE_CONTEXT,
  type AnyElysia,
} from '@zjarlin/platform-http/backend'
import {
  PLATFORM_ERROR_STATUS,
  platformError,
  type HttpContext,
  type PlatformErrorKind,
} from '@zjarlin/platform-http-contract/shared'

/**
 * 用官方 Elysia 插件打一次路由，并把响应还原成原用例能断言的形状。
 *
 * 这一层只做**传输适配**，不改业务判据：`Request` 上挂 `ROUTE_CONTEXT`
 * （与宿主组合根一致），`app.handle(request)` 返回的 200 正文按 JSON 解析；
 * 4xx/5xx 的 JSON 错误还原成带 `kind` / `status` 的平台错误；Elysia 原生
 * 路由未命中（纯文本 `NOT_FOUND`）还原成 {@link NOT_HANDLED}。
 */
export interface RouteCallInput {
  readonly method?: string
  /** 功能包自己的相对路径，可带 `/admin-api` 前缀。 */
  readonly path: string
  readonly context: HttpContext
  readonly query?: string
  /** 对象会 `JSON.stringify`；字符串原样发送。 */
  readonly body?: unknown
  readonly rawBody?: string
  /** `null` 表示故意不发 `Content-Type`；缺省发 `application/json`。 */
  readonly contentType?: string | null
}

export async function callRoute(
  app: AnyElysia,
  input: RouteCallInput,
): Promise<unknown | typeof NOT_HANDLED> {
  const path = input.path.replace(/^\/admin-api(?=\/)/, '')
  const search = input.query === undefined ? '' : `?${input.query}`
  const headers = new Headers()
  const contentType = input.contentType === undefined ? 'application/json' : input.contentType
  if (contentType !== null) headers.set('content-type', contentType)

  const init: RequestInit = { method: input.method ?? 'GET', headers }
  if (input.rawBody !== undefined) {
    init.body = input.rawBody
  } else if (input.body !== undefined) {
    init.body = typeof input.body === 'string' ? input.body : JSON.stringify(input.body)
  }

  const request = new Request(`http://route.test${path}${search}`, init)
  ;(request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] = input.context

  const response = await app.handle(request)
  const text = await response.text()
  if (isRouteMiss(response, text)) return NOT_HANDLED
  if (response.status >= 400) throw errorOf(response.status, text)
  if (text.length === 0) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    // 驱动端点只回 JSON；保留纯文本分支是为了不把「返回了文本」误报成解析失败。
    return text
  }
}

/** Elysia 的路由未命中是纯文本 `NOT_FOUND`；JSON 404 是业务错误，不能吞。 */
function isRouteMiss(response: Response, text: string): boolean {
  if (response.status !== 404) return false
  const contentType = response.headers.get('content-type') ?? ''
  return !contentType.includes('json') && text.trim() === 'NOT_FOUND'
}

/** 把 `createRoutePlugin` 的错误信封还原成带 `kind` / `status` 的平台错误。 */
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
