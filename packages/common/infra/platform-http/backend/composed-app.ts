/**
 * 生产宿主的官方 Elysia 组合。
 *
 * 功能包插件用 `.use()` 挂到同一个 App 上，对外只暴露这一份 `fetch`。
 * 不再做最长前缀分发，也不再把响应套进 `{code,data,msg}`。
 *
 * 运行期插件装卸会换一整份新 App，而不是往已经编译过的实例上追加路由
 * （Elysia 在首次请求后追加路由会静默 404）。类型上的完整 `~Routes` 仍由
 * 各包的静态 `createApiApp` / Eden 契约给出；这里的数组是运行期清单，
 * 不声称自己保留了元组类型。
 */
import { Elysia, type AnyElysia } from "elysia"

import {
  isPlatformError,
  type HttpContext,
} from "@zjarlin/platform-http-contract/shared"

import { withCallFrame } from "./aspects.ts"
import { ROUTE_CLIENT_IP, ROUTE_ORIGINAL_METHOD } from "./request-facts.ts"
import { ROUTE_CONTEXT, type ApiController } from "./route-app.ts"

/** 宿主解析登录态的最小面；不依赖具体 JWT 实现。 */
export interface ComposedContextSource {
  validate(headers: Headers): void
  authenticated(headers: Headers): Promise<HttpContext>
  anonymous(headers: Headers): HttpContext
}

export interface ComposedAppOptions {
  readonly name: string
  /** 部署前缀，例如 `/admin-api`。健康检查不在这个前缀下。 */
  readonly apiPrefix: string
  readonly plugins: readonly AnyElysia[]
  readonly contexts: ComposedContextSource
}

export interface ComposedApp {
  /** 官方入口。`Bun.serve({ fetch: app.fetch })` 用这一份。 */
  readonly fetch: (request: Request) => Promise<Response>
  /** 契约测试与进程内传输用的同一条入口，可附带套接字对端地址。 */
  readonly handleRequest: (request: Request, clientIp?: string | null) => Promise<Response>
  readonly elysia: AnyElysia
}

/**
 * 从 Controller 取出各自新建的 Elysia 插件，并按端点拒绝重复注册。
 *
 * 插件必须是 Elysia 实例。旧的 `Elysia 插件` 分发对象在这里直接失败，
 * 避免宿主悄悄退回最长前缀适配器。
 */
export function elysiaPluginsOf(controllers: Iterable<ApiController>): readonly AnyElysia[] {
  const claimed = new Map<string, string>()
  const plugins: AnyElysia[] = []
  for (const controller of controllers) {
    const contributed = contributedPlugins(controller)
    if (contributed.length === 0) continue
    const owner = controller.constructor.name
    for (const plugin of contributed) {
      assertElysiaPlugin(plugin, owner)
      for (const route of plugin.routes) {
        const method = String(route.method).toUpperCase()
        if (method === "ALL" || method === "WS") continue
        const key = `${method} ${route.path}`
        const previous = claimed.get(key)
        if (previous !== undefined) {
          throw new Error(
            `同一个端点被两个 Controller 认领：${key}（${previous} 与 ${owner}）。`,
          )
        }
        claimed.set(key, owner)
      }
      plugins.push(plugin)
    }
  }
  return plugins
}

/**
 * 组合成单个对外 App。
 *
 * `plugins` 是运行期数组，`.use(array)` 能挂上路由，但返回类型不会累积
 * `~Routes`。调用方不要把这个返回值当成 Eden 的类型源。
 */
export function createComposedApp(options: ComposedAppOptions): ComposedApp {
  const apiPrefix = options.apiPrefix.replace(/\/$/, "")
  const elysia = new Elysia({
    name: options.name,
    aot: false,
  }).use(options.plugins as AnyElysia[])

  // 触发编译，拿到不经包装的 fetch，避免包装函数调用自己。
  const native = elysia.fetch.bind(elysia)
  const fetch = async (request: Request): Promise<Response> => {
    const clientIp = readClientIp(request)
    let context: HttpContext
    try {
      options.contexts.validate(request.headers)
      context = await resolveContext(options.contexts, request.headers)
    } catch (error) {
      return errorResponse(error)
    }
    const carrier = request as unknown as Record<symbol, unknown>
    carrier[ROUTE_CONTEXT] = context
    const url = new URL(request.url)
    /**
     * **交给 Elysia 的路径不含部署前缀**（`API_PREFIX`），与迁移前适配器的
     * `HttpPluginRequest.path` 同一口径。
     *
     * 功能包插件按 `routeKey`（`/system/user`、`/infra/file`、`/runtime-crud`）
     * 自建 Elysia 实例；部署前缀是宿主这一层的事。旧适配器在分发前就把
     * `/admin-api` 剥掉了，因此处理器里所有「取第 N 段路径」的写法（文件内容 id、
     * 运行期 CRUD 的资源编码、IoT 的 driver/component id）都以
     * `/runtime-crud/orders/metadata` 这种形状为基准。
     *
     * 官方组合把前缀挂到外层 Elysia 上以后，同一条请求到了处理器里变成
     * `/admin-api/runtime-crud/orders/metadata`，那些下标整体右移一段 ——
     * 症状是 `资源不存在` / `文件不存在` 变成 `请求参数 id 格式错误`，
     * 而路由本身已经命中，日志与类型检查都不会报错。所以剥前缀放在这里，
     * 只做一次，处理器看到的就是与旧路径同形的相对路径。
     */
    let routed = stripApiPrefix(request, url, apiPrefix)
    /**
     * `HEAD` 交给 Elysia 之前先改成 `GET`，原始方法挂在符号上。
     *
     * 旧适配器照抄了 Ktor 的 `AutoHeadResponse`：HEAD 重派给同一条 GET 处理器，
     * 再把正文丢掉；处理器据此区分「HEAD + Range 是 200」与「GET + Range 是 206」
     * （`/infra/file/content/{id}`，文件头有实测表）。Elysia 自己不把 HEAD
     * 映射到 GET —— 实测直接回原生 404，于是「探测文件能否续传」的请求会
     * 看起来像端点没注册。
     */
    if (request.method.toUpperCase() === "HEAD") {
      routed = asHeadReplay(routed)
    }
    return withCallFrame(
      {
        context,
        routeKey: pathnameOf(routed),
        method: request.method.toUpperCase(),
        path: pathnameOf(routed),
      },
      () => native(routed),
    )
  }

  return {
    elysia,
    fetch,
    handleRequest(request: Request, clientIp?: string | null): Promise<Response> {
      if (clientIp !== undefined) {
        ;(request as unknown as Record<symbol, unknown>)[ROUTE_CLIENT_IP] = clientIp
      }
      return fetch(request)
    },
  }
}

/** 监听器在调用 `app.fetch` 之前把套接字地址挂上；`Request` 本身没有这个字段。 */
export function attachClientIp(request: Request, clientIp: string | null): void {
  ;(request as unknown as Record<symbol, unknown>)[ROUTE_CLIENT_IP] = clientIp
}

function readClientIp(request: Request): string | null | undefined {
  const value = (request as unknown as Record<symbol, unknown>)[ROUTE_CLIENT_IP]
  if (value === undefined || value === null || typeof value === "string") return value
  return undefined
}

async function resolveContext(contexts: ComposedContextSource, headers: Headers): Promise<HttpContext> {
  try {
    return await contexts.authenticated(headers)
  } catch (error) {
    // 没令牌或令牌无效时先挂匿名上下文，由路由切面决定这条路要不要 401。
    // 在这里直接 401 会让未注册路径也变成 401，官方 404 就看不见了。
    if (isPlatformError(error) && error.kind === "authentication") {
      return contexts.anonymous(headers)
    }
    throw error
  }
}

function errorResponse(error: unknown): Response {
  if (isPlatformError(error)) {
    return Response.json(
      { message: error.message, kind: error.kind },
      { status: error.status },
    )
  }
  const message = error instanceof Error ? error.message : "服务器内部错误"
  return Response.json({ message }, { status: 500 })
}

function contributedPlugins(controller: ApiController): readonly unknown[] {
  const many = controller.routeApps
  if (many === undefined) {
    return controller.routeApp === undefined ? [] : [controller.routeApp]
  }
  if (controller.routeApp === undefined) return many
  return [controller.routeApp, ...many]
}

function assertElysiaPlugin(value: unknown, owner: string): asserts value is AnyElysia {
  if (value !== null && typeof value === "object" && typeof (value as AnyElysia).use === "function") {
    return
  }
  throw new Error(
    `${owner} 没有导出 Elysia 插件。宿主只接受 new Elysia().get().post() 的实例，不再接受旧的路由分发对象。`,
  )
}

/**
 * 把请求 URL 剥掉部署前缀，得到 Elysia 插件与处理器共享的**相对路径**。
 *
 * 只剥「前缀 + `/`」这一种形状：`/admin-api` 本身（或 `/admin-api2/...`）
 * 原样转发，交给 Elysia 回原生 404 —— 不能把 `/admin-api2` 误剥成 `2`。
 *
 * 用 `new Request(url, request)` 而不是手工复制 method/headers/body：multipart
 * 的 boundary、空体与已声明 `content-length` 的语义都由运行时原样接过去。
 * 请求上挂的平台符号（鉴权上下文、套接字地址、原始方法）逐个抄到新对象上，
 * 否则 `clientIpOf()` / `originalMethodOf()` 会在剥前缀之后同时失明。
 */
function stripApiPrefix(request: Request, url: URL, apiPrefix: string): Request {
  if (apiPrefix.length === 0 || !url.pathname.startsWith(`${apiPrefix}/`)) return request
  const pathname = url.pathname.slice(apiPrefix.length)
  const routed = new Request(`${url.origin}${pathname}${url.search}`, request)
  const source = request as unknown as Record<symbol, unknown>
  const target = routed as unknown as Record<symbol, unknown>
  for (const symbol of Object.getOwnPropertySymbols(request)) {
    target[symbol] = source[symbol]
  }
  return routed
}

function pathnameOf(request: Request): string {
  return new URL(request.url).pathname
}

/** HEAD 重派成 GET，并把原方法留给处理器（见调用点注释）。 */
function asHeadReplay(request: Request): Request {
  const replay = new Request(request.url, { method: "GET", headers: request.headers })
  const source = request as unknown as Record<symbol, unknown>
  const target = replay as unknown as Record<symbol, unknown>
  for (const symbol of Object.getOwnPropertySymbols(request)) {
    target[symbol] = source[symbol]
  }
  target[ROUTE_ORIGINAL_METHOD] = "HEAD"
  return replay
}
