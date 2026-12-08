/**
 * 浏览器侧实现：调本仓 `/admin-api/tunnel/**`。
 *
 * 为什么不直连宿主机 agent：agent 的令牌只能在服务端持有（浏览器里一份就等于公开），
 * 而且宿主机 agent 绑在 docker 网桥上，浏览器根本到不了。
 *
 * E3 起改用 Eden：路径、query 与响应类型由 `shared/eden.ts` 的路由表推导。
 * 传输仍走宿主 `HOST_REQUEST_CLIENT.raw`，鉴权、租户头、401 刷新与
 * 403 租户分叉自愈只有一份实现。
 */
import { treaty } from '@elysiajs/eden'
import { inject, Single } from '@zjarlin/cordis-ext/frontend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import type { TunnelApiClient } from '../shared/eden.ts'
import type { TunnelHealth, TunnelListResult, TunnelOverview, TunnelQuery } from '../shared/models.ts'
import { TunnelService } from '../shared/service.ts'

@Single(TunnelService)
export class HttpTunnelServiceImpl extends TunnelService {
  private readonly api: TunnelApiClient

  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
    this.api = treaty('http://localhost', {
      // 宿主策略层已经拼好 apiBase；Eden 只负责把路径与 query 交给它。
      // 隧道响应里的 `checkedAt` / `at` 是字符串，Eden 默认的启发式日期解析会把
      // 它们改成 `Date`，与 shared 声明的线协议分叉。
      parseDate: false,
      fetcher: ((input: string | URL | Request, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        // treaty 的 domain 只提供稳定 origin，真正的 `apiBase` 由宿主策略层拼。
        // 这里只取 pathname + search，避免把 `http://localhost` 带进 URL。
        const parsed = new URL(url)
        const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
        const headers = new Headers(init?.headers)
        // Eden 的 GET 不带 body；其它方法原样转交，策略层负责 JSON / FormData 编码。
        return this.request.raw({
          url: `${parsed.pathname}${parsed.search}`,
          method,
          headers,
          ...(init?.body == null ? {} : { data: init.body }),
          ...(init?.signal == null ? {} : { signal: init.signal }),
        })
      }) as typeof fetch,
    }) as unknown as TunnelApiClient
  }

  async overview(signal?: AbortSignal): Promise<TunnelOverview> {
    return unwrap(await this.api.tunnel.overview.get(requestOptions(signal)))
  }

  async list(query: TunnelQuery, signal?: AbortSignal): Promise<TunnelListResult> {
    return unwrap(await this.api.tunnel.list.get({ query, ...requestOptions(signal) }))
  }

  async health(signal?: AbortSignal): Promise<TunnelHealth> {
    return unwrap(await this.api.tunnel.health.get(requestOptions(signal)))
  }
}

/** 有取消信号时才带 `fetch`，避免 `exactOptionalPropertyTypes` 收到显式 `undefined`。 */
function requestOptions(signal?: AbortSignal): { fetch?: RequestInit } {
  return signal === undefined ? {} : { fetch: { signal } }
}

/**
 * Eden 的 `{ data, error }` 联合 → 页面沿用的「成功值 / 抛错」契约。
 *
 * 业务失败由这里翻译成异常。会话失败（401 / 租户分叉 403）更早一步在
 * `HOST_REQUEST_CLIENT.raw` 抛出，宿主的策略层才能清会话并跳登录页；所以
 * 页面只 catch 一种形状，两种失败都带可读 `message`。
 */
function unwrap<T>(response: { readonly data: T | null; readonly error: unknown }): T {
  if (response.error !== null && response.error !== undefined) {
    // Eden 的错误对象本身是 `Error`，但 `message` 是 `[object Object]`：
    // 真正可读的原因在 `error.value.msg` 里。先取信封文案，再退回错误对象。
    const message = errorMessageOf(response.error)
    throw Object.assign(new Error(message), response.error as object)
  }
  if (response.data === null) {
    throw new Error('API 响应缺少 data。')
  }
  // Eden 对 204 返回空字符串，类型层仍按模型声明；这里显式挡下，避免页面
  // 把 `''` 当成 `TunnelOverview` 去读 `health`。
  if ((response.data as unknown) === '') {
    throw new Error('API 响应缺少 data。')
  }
  return response.data as T
}

/**
 * Eden 的 error value 可能是后端错误信封 `{code,msg}`，也可能只是一段字符串。
 *
 * 直接 `String(value)` 会把对象变成 `[object Object]`，页面最终只看到这个——
 * 用户既不知道是「没权限」还是「会话过期」。这里优先取 `msg` / `message`，
 * 再退回字符串化，保证页面错误条至少能说明服务端给了什么。
 */
function errorMessageOf(error: unknown): string {
  const value = (error as { value?: unknown }).value
  if (value !== null && typeof value === 'object') {
    const envelope = value as { msg?: unknown; message?: unknown }
    if (typeof envelope.msg === 'string' && envelope.msg !== '') return envelope.msg
    if (typeof envelope.message === 'string' && envelope.message !== '') return envelope.message
  }
  if (typeof value === 'string' && value !== '') return value
  const fallback = error instanceof Error ? error.message : ''
  return fallback === '' || fallback === '[object Object]' ? '请求失败' : fallback
}
