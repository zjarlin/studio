import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { NOT_HANDLED, ROUTE_CONTEXT } from '@zjarlin/platform-http/backend'

type RouteApp = { handle(request: Request): Promise<Response> }

export interface RouteCallInit<C extends HttpContext> {
  readonly method?: string
  readonly query?: string
  readonly context: C
  readonly headers?: Record<string, string>
  readonly body?: string
}

/**
 * 功能包用例入口：按官方 Elysia 插件方式发请求。
 *
 * `createRoutePlugin()` 返回的是 Elysia 实例，不再是旧 `HttpPlugin` 分发对象；
 * 用例仍然需要旧适配器的两条语义：未命中返回 `NOT_HANDLED`，平台错误以异常
 * 暴露给断言。这个薄壳只复刻这两点，不介入路由或参数解析。
 */
export async function callRoute<C extends HttpContext>(
  app: RouteApp,
  path: string,
  init: RouteCallInit<C>,
): Promise<unknown | typeof NOT_HANDLED> {
  const url = `http://localhost${path}${init.query === undefined ? '' : `?${init.query}`}`
  const request = new Request(url, {
    method: init.method ?? 'GET',
    ...(init.headers === undefined ? {} : { headers: init.headers }),
    ...(init.body === undefined ? {} : { body: init.body }),
  })
  ;(request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] = init.context
  const response = await app.handle(request)
  const text = await response.text()
  const isJson = response.headers.get('content-type')?.includes('application/json') === true
  if (!isJson && (response.status === 404 || response.status === 405)) return NOT_HANDLED
  const payload = text.length === 0 ? null : JSON.parse(text) as Record<string, unknown> | null
  if (response.status === 404 || response.status === 405) {
    if (payload === null || typeof payload.kind !== 'string') return NOT_HANDLED
  }
  if (response.status >= 400) {
    const message = typeof payload?.message === 'string' ? payload.message : `HTTP ${response.status}`
    const error = new Error(message)
    if (typeof payload?.kind === 'string') {
      Object.assign(error, { kind: payload.kind, status: response.status })
    }
    throw error
  }
  return payload
}
