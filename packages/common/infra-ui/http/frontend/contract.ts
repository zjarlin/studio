import type { Token } from '@zjarlin/cordis-ext/resolver'

export const HOST_REQUEST_CLIENT: Token<RequestClient> = Symbol.for('zjarlin.http.client')
/**
 * JSON 业务调用的注入名。
 *
 * 与 `HOST_REQUEST_CLIENT` 是同一个容器键：Eden 的 get/post/put/delete 和
 * 下载/上传共用一份会话策略。业务页面注入这个名字，避免再检索出旧传输名。
 */
export const EDEN_CLIENT: Token<RequestClient> = HOST_REQUEST_CLIENT
/** Cordis 上沿用的服务名，与容器键的历史名称不同。 */
export const HOST_REQUEST_CLIENT_NAME = 'host:request'

/**
 * 「网络那一跳」的端口：`fetch` 的形状，可被宿主整体替换。
 *
 * ## 为什么在 `HOST_REQUEST_CLIENT` 之外还要这一个
 *
 * `HOST_REQUEST_CLIENT` 是**策略层**：演示数据路由、401 无感刷新、错误文案、
 * 菜单变更事件、`apiBase` 拼接。这些在任何部署形态下都必须**逐字相同**，
 * 而且已经由 `transport.mjs` 的用例钉住。
 *
 * `HOST_NETWORK_FETCH` 是**物理层**：把 (url, init) 变成 `Response`。
 * 默认就是浏览器自带的 `fetch`；宿主可以整体替换这一跳（测试夹具、跨域代理、
 * 演示环境），而策略层一行不改。
 *
 * 实测教训（2026-11-22）：一开始的做法是让宿主**整体替换**
 * `HOST_REQUEST_CLIENT`，结果 6 条请求仍然打到远端域名 ——
 * `ui-kit` 自己的 `features/account/account.ts`、`profileAccount.ts`、
 * `useMenuNavigation.ts` 曾使用模块级请求单例，
 * 配置中心读 `/system/app-config` 用 `globalThis.fetch`，
 * 刷新令牌用 `features/account/refresh.mjs` 的默认 `fetcher`。
 * 这三处**都不经过** `HOST_REQUEST_CLIENT`，替换它对它们完全不可见。
 *
 * 反过来只替换这一跳就没有这个漏洞：上述三处本来就已经/应当从同一个
 * 解析器取 `fetch`，而策略层一行不改，也就不会出现「两条通路各说各话」。
 */
export const HOST_NETWORK_FETCH: Token<RequestFetcher> = Symbol.for('zjarlin.http.fetch')

/** 演示模式的数据源端口；实现由独立的系统演示包绑定。 */
export const HOST_DEMO_TRANSPORT: Token<DemoTransport> = Symbol.for('zjarlin.http.demo')

/** 演示数据传输端口：请求策略只认这一个方法。 */
export interface DemoTransport {
  request(method: string, options: RequestOptions): Promise<unknown>
}


/**
 * 与 `fetch` 同形但**只接受字符串 url**。
 *
 * 收窄 `RequestInfo | URL` 是为了让实现方不必处理 `Request` 对象入参：
 * 全部调用点（`transport.mjs`、`client.mjs`、`refresh.mjs`）传的都是拼好的字符串。
 * 放宽成 `RequestInfo` 会变成「声称支持、实际没有用例」，比不收窄更危险。
 */
export type RequestFetcher = (input: string, init: RequestInit) => Promise<Response>

/** 页面包使用的 HTTP 请求选项；与宿主 `@/config/axios` 的调用约定一致。 */
export interface RequestOptions {
  url: string
  params?: Record<string, unknown> | object
  data?: unknown
  /** 与 fetch 的 HeadersInit 对齐，宿主 axios / fetch 两种传输都能直接接收。 */
  headers?: RequestInit['headers']
  headersType?: string
  responseType?: string
  method?: string
  mode?: 'api' | 'demo'
  signal?: AbortSignal
  timeout?: number
  [key: string]: unknown
}

/** 页面包可见的请求门面。 */
export interface RequestClient {
  get<T = any>(options: RequestOptions): Promise<T>
  post<T = any>(options: RequestOptions): Promise<T>
  postOriginal(options: RequestOptions): Promise<unknown>
  put<T = any>(options: RequestOptions): Promise<T>
  delete<T = any>(options: RequestOptions): Promise<T>
  download<T = any>(options: RequestOptions): Promise<T>
  upload<T = any>(options: RequestOptions): Promise<T>
  /**
   * 策略层原始出口：鉴权、租户头与 401/403 自愈之后返回最终 `Response`。
   *
   * 供 Eden 这类需要自己解析状态的客户端使用。会话失败（HTTP 或信封里的 401、
   * 租户分叉 403）仍按旧契约**抛出**带 `status` / `tenantDrift` 的错误，只有
   * 业务失败才作为 `Response` 交回。不要在这里绕过策略直接 `fetch`，否则并发
   * 刷新、租户分叉与演示模式都会各走一套。
   */
  raw(options: RequestOptions): Promise<Response>
}
