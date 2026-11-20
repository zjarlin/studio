import {
  isPlatformError,
  platformError,
  type CallContext,
} from '@zjarlin/platform-http/shared'
import {
  LEGACY_INVALID_TOKEN_MESSAGE,
  NOT_HANDLED,
  type LegacyRouteModule,
  type LegacyRouteRequest,
  type LegacyRouteSpec,
  type SystemAuthApi,
  type SystemRequestContextResolver,
  type SystemRuntimeApi,
} from '../shared/index.ts'
import { failureEnvelope, jsonResponse, successEnvelope } from './envelope.ts'
import { isBusinessError } from './legacy-business-error.ts'
import { requireLegacyPrincipal } from './legacy-principal.ts'
import { normalizeError } from './errors.ts'
import { decodeResourceCode, jsonObjectBody, recordOf } from './request.ts'

/**
 * 「这条路径根本没有对应的路由」—— 与业务里的 `notFound`（资源不存在）是两回事。
 *
 * Ktor 侧这张表是由框架自己产生的：
 *
 * ```kotlin
 * status(HttpStatusCode.NotFound) { call, status ->
 *     call.respond(status, CommonResult.error(status.value, "请求地址不存在"))
 * }
 * ```
 *
 * 它是 `StatusPages` 里**唯一**真的回非 200 的分支；其余六个
 * （`PlatformException` / `RequestValidationException` / `IllegalArgumentException` /
 * 缺参 / 参数格式 / 请求体 / 未处理的 500）全部 `call.respond(HttpStatusCode.OK, …)`。
 * 182 上逐条实测：缺 token → `http=200 code:401`；`?id=abc` → `http=200 code:400`；
 * `/system/area/tree` 的 500 → `http=200 code:500`；未注册路径 → `http=404
 * {"code":404,"msg":"请求地址不存在"}`。
 *
 * 用单独的类而不是 `platformError('notFound', …)`：后者的 `msg` 是
 * `请求资源不存在`（`NotFoundException` 的默认文案，用于「资源查不到」），
 * 和这里的 `请求地址不存在`（「路由没注册」）是两个不同的用户可见文案。
 * 前端按文案分支，混成一条会让「端点没迁」看起来像「数据被删了」。
 */
class RouteNotRegistered extends Error {
  constructor() {
    super('请求地址不存在')
    this.name = 'RouteNotRegistered'
  }
}

/**
 * 「路径存在、方法不对」—— Ktor 的 `HttpStatusCode.MethodNotAllowed`。
 *
 * 与 {@link RouteNotRegistered} 是**两种**结果，不能混：
 *
 * - Ktor 对「这个 method 在整棵路由树里没有任何叶子」的请求，由引擎直接回
 *   `405` + **空体**（不进 `StatusPages`，所以没有信封、没有 `msg`）；
 * - 路径压根不存在时才是 `404` + `{"code":404,"msg":"请求地址不存在"}`。
 *
 * 182 实测：`GET /system/dept/create` → `405` 空体、`Content-Length: 0`；
 * 而 `GET /system/dept/nope` → `404` 信封。旧前端据此区分「按钮拼错了方法」
 * 与「端点没迁」，合成一条会让前者看起来像后者。
 */
class MethodNotAllowed extends Error {
  constructor() {
    super('')
    this.name = 'MethodNotAllowed'
  }
}

export interface LegacyAppOptions {
  readonly apiPrefix: string
  readonly auth: SystemAuthApi
  readonly runtime: SystemRuntimeApi
  readonly contexts: SystemRequestContextResolver
  /**
   * 各功能包提供的旧协议路由模块。
   *
   * 适配器本身**不**知道 `/system/area` 有哪些端点：它只做信封、鉴权、错误翻译与分发。
   * 否则每迁一个模块都要改这个文件，适配器就变成所有业务的路由总表，与「一个功能一个包」
   * 直接冲突。按 `routeKey` 最长前缀匹配：`/system/menu` 不会吃掉 `/system/menu/metadata`。
   */
  readonly modules?: readonly LegacyRouteModule[]
}

/** 把旧 `/admin-api/**` 请求映射到共享认证与 runtime 能力。 */
export class LegacyHttpApplication {
  constructor(private readonly options: LegacyAppOptions) {}

  async handleRequest(request: Request): Promise<Response> {
    try {
      // ① 租户请求头校验，在**路由匹配之前**。
      //
      // 182 实测：`GET /nope` 带 `tenant-id: abc` 回 `500 请求头 tenant-id 必须是整数`，
      // 而不是 404 —— Kotlin 的 `TenantContextValidation` 是 `Application.onCall`，
      // 挂在整条流水线的最前面。放在路由之后会让「拼错路径 + 坏租户头」
      // 从租户报错变成 404，用户按「路径不存在」去查一个根本不相干的问题。
      this.options.contexts.validate(request.headers)

      const path = this.routePath(request)
      const route = this.matchRoute(request, path)
      const context = await this.contextOf(request, route)
      // `HEAD` 不只是「匹配到 GET」：Ktor 的 `AutoHeadResponse` 会把它**重派**给
      // 那条 `GET` 的处理器（因此 `HEAD /system/dept/list` 与 `GET` 同状态码、
      // 同 `Content-Length`），最后再把 body 丢掉。只改匹配、不改分派会让
      // `handle` 看到 `method === 'HEAD'` 而返回 `NOT_HANDLED` → 404。
      const isHead = request.method.toUpperCase() === 'HEAD'
      const payload = await this.dispatch(
        isHead ? new Request(request, { method: 'GET' }) : request,
        context,
        path,
      )
      const response = jsonResponse(successEnvelope(payload))
      if (!isHead) {
        return response
      }
      // body 丢掉、头保留（含 `content-length`）：这是 Ktor `AutoHeadResponse` 的形状，
      // 也是 HTTP 对 HEAD 的要求 —— 客户端靠 `content-length` 判断资源大小。
      return new Response(null, { status: response.status, headers: response.headers })
    } catch (error) {
      return this.errorResponse(error)
    }
  }

  /**
   * 路由匹配：算出这条请求命中哪条已注册路由。
   *
   * 三种结果对应 JVM 上三种**互不重叠**的响应，不能合并：
   *
   * | 情况 | Ktor | 这里 |
   * | --- | --- | --- |
   * | 路径 + 方法都命中 | 进叶子，再做鉴权 | 返回 `LegacyRouteSpec` |
   * | 路径命中（静态）、方法不命中 | `405` 空体 | 抛 {@link MethodNotAllowed} |
   * | 路径不命中（含动态路径的方法不匹配） | `404` 信封 | 抛 {@link RouteNotRegistered} |
   *
   * 动态路径为什么归 404：Ktor 的路由树里 `/{code}/page` 下只挂了 `GET`，
   * 于是 `DELETE /runtime-crud/orders/page` 连方法选择器都匹配不到，
   * 落到「没有叶子」→ 404（182 实测）。静态路径的 `GET /create` 则先命中
   * `route("/create")` 这个中间节点、再因没有对应 method 而 405。这个差别
   * 只在**方法不匹配**时可见，命中时两者行为一致。
   */
  private matchRoute(request: Request, path: string): LegacyRouteSpec {
    const method = request.method.toUpperCase()
    const specs = this.routes()
    const exact = specs.find((spec) => spec.method === method && pathMatches(spec.path, path))
    if (exact !== undefined) {
      return exact
    }
    // `HEAD` 不单独声明：Ktor 的 `AutoHeadResponse` 由 `GET` 派生，于是
    // `HEAD /system/dept/list` 命中的就是那条 `GET`（182 实测：HEAD 与 GET 同状态码）。
    if (method === 'HEAD') {
      const derived = specs.find((spec) => spec.method === 'GET' && pathMatches(spec.path, path))
      if (derived !== undefined) {
        return derived
      }
    }
    // 方法不匹配时，只有**静态**路径才是 405。动态路径（`/runtime-crud/:code/page`）
    // 的方法选择器挂在叶子上，方法不对时叶子不存在，Ktor 落回 404（182 实测
    // `DELETE /runtime-crud/orders/page` → 404 信封）。
    if (specs.some((spec) => !spec.path.includes(':') && pathMatches(spec.path, path))) {
      throw new MethodNotAllowed()
    }
    throw new RouteNotRegistered()
  }

  /** 全部已注册路由：内建端点 + 各功能包声明，去重后供匹配使用。 */
  private routes(): readonly LegacyRouteSpec[] {
    const specs: LegacyRouteSpec[] = [...BUILTIN_ROUTES]
    for (const module of this.options.modules ?? []) {
      specs.push(...module.routes)
    }
    return specs
  }

  /**
   * 取请求上下文。
   *
   * 走到这里时**路由已经命中**（否则 `matchRoute` 已经抛了），所以只剩「要不要主体」
   * 这一个判断：`anonymous: true` 的路由用 `anonymous()`，其余用 `authenticated()`。
   *
   * 之前这里是「不是四个公开路径就当已登录」，而 `authenticated()` 在无令牌时
   * 返回的不是错误而是**无主体上下文** —— 于是 `/system/dept`、`/system/menu`、
   * `/system/foundation`、`/system/area` 的读端点对匿名请求全部放行，客户端只要
   * 自带 `visit-tenant-id` 就能读到整张表。现在改成：命中受保护路由却拿不到主体，
   * 直接 401。
   */
  private async contextOf(request: Request, route: LegacyRouteSpec): Promise<CallContext> {
    if (route.anonymous === true) {
      return this.options.contexts.anonymous(request.headers)
    }
    const context = await this.options.contexts.authenticated(request.headers)
    if (context.principal === undefined || context.principal === null) {
      // 文案逐字对齐 Kotlin `INVALID_TOKEN_MESSAGE`：缺令牌与验签失败在 JVM 上
      // 是同一句，前端按这一句判断「跳登录」。
      throw platformError('authentication', LEGACY_INVALID_TOKEN_MESSAGE)
    }
    return context
  }

  private async dispatch(request: Request, context: CallContext, path: string): Promise<unknown> {
    const query = new URL(request.url).searchParams
    // 内建端点优先：认证与 runtime CRUD 由本包实现，功能包模块不该被允许覆盖它们。
    const builtin = await this.builtinRequest(request, context, path, query)
    if (builtin !== NOT_HANDLED) {
      return builtin
    }
    return this.moduleDispatch(request, context, path, query)
  }

  /**
   * 分发到功能包模块。
   *
   * 最长前缀优先，且必须落在**段边界**上：`/system/area` 不该吃掉 `/system/areas`。
   * 一个模块返回 `NOT_HANDLED` 就继续试下一个更短的前缀，这样同一 `routeKey` 下的
   * 不同子路径可以由不同模块各自实现，而它们之间不需要互相知道。
   */
  private async moduleDispatch(
    request: Request,
    context: CallContext,
    path: string,
    query: URLSearchParams,
  ): Promise<unknown> {
    const modules = this.options.modules ?? []
    const candidates = modules
      .filter((module) => path === module.routeKey || path.startsWith(`${module.routeKey}/`))
      .sort((left, right) => right.routeKey.length - left.routeKey.length)
    const input: LegacyRouteRequest = { request, context, path, query }
    for (const module of candidates) {
      const result = await module.handle(input)
      if (result !== NOT_HANDLED) {
        return result
      }
    }
    // 没有模块认领 → 等价于 Ktor 里没注册过这条路由。
    throw new RouteNotRegistered()
  }

  /**
   * 内建端点：认证、个人资料与 runtime CRUD，本仓所有宿主都要有。
   *
   * 这里**不再**逐个端点判登录：鉴权已由 {@link contextOf} 在路由命中
   * 之后统一做完。两处各判一次的问题不是性能，而是文案 —— 下面的
   * `updatePassword` 曾经自己再判一次并抛 `未登录`，与适配器的
   * `未登录或令牌已失效` 在同一个请求上给出两句不同的话。
   */
  private async builtinRequest(
    request: Request,
    context: CallContext,
    path: string,
    query: URLSearchParams,
  ): Promise<unknown> {
    if (request.method === 'GET' && path === '/system/captcha/config') {
      return { enabled: false, type: 'blockPuzzle' }
    }
    if (request.method === 'POST' && path === '/system/auth/login') {
      const body = await jsonObjectBody(request)
      return this.options.auth.login(body.username, body.password)
    }
    if (request.method === 'POST' && path === '/system/auth/refresh-token') {
      return this.options.auth.refresh(query.get('refreshToken'))
    }
    if (request.method === 'POST' && path === '/system/auth/logout') {
      return this.options.auth.revoke(context.accessToken ?? null)
    }
    if (request.method === 'GET' && path === '/system/auth/get-permission-info') {
      return this.options.auth.permissionInfo(requireLegacyPrincipal(context).userId)
    }
    if (request.method === 'GET' && path === '/system/user/profile/get') {
      return this.options.auth.profile(requireLegacyPrincipal(context).userId)
    }
    if (request.method === 'PUT' && path === '/system/user/profile/update') {
      const principal = requireLegacyPrincipal(context)
      const body = await jsonObjectBody(request)
      return this.options.auth.updateProfile(principal.userId, body)
    }
    if (request.method === 'PUT' && path === '/system/user/profile/update-password') {
      const principal = requireLegacyPrincipal(context)
      const body = await jsonObjectBody(request)
      // 走到这里 `accessToken` 一定非空：`contextOf` 要求主体，而主体只能由令牌解出。
      // 仍然显式判一次并把 `null` 挡在 facade 之外，是因为 `SystemAuthApi` 的签名
      // 允许 `null`（tRPC 一侧确实可能没有令牌），把这个不变量写死在边界上比
      // 让两边的实现各自猜更省事。
      return this.options.auth.updatePassword(
        principal.userId,
        body.oldPassword,
        body.newPassword,
        context.accessToken ?? null,
      )
    }
    if (path === '/runtime-crud/resources' && request.method === 'GET') {
      return this.options.runtime.resources(context)
    }
    const runtime = /^\/runtime-crud\/([^/]+)\/(metadata|page|create|update|delete)$/.exec(path)
    if (runtime === null) {
      return NOT_HANDLED
    }
    const code = decodeResourceCode(runtime[1] ?? '')
    const operation = runtime[2]
    if (operation === 'metadata' && request.method === 'GET') {
      return this.options.runtime.metadata(code, context)
    }
    if (operation === 'page' && request.method === 'GET') {
      return this.options.runtime.page(code, context, recordOf(query))
    }
    if ((operation === 'create' && request.method === 'POST') || (operation === 'update' && request.method === 'PUT')) {
      const input = await jsonObjectBody(request)
      if (operation === 'create') {
        return this.options.runtime.create(code, context, input)
      }
      return this.options.runtime.update(code, context, input)
    }
    if (operation === 'delete' && request.method === 'DELETE') {
      const id = query.get('id')?.trim() ?? ''
      if (id.length === 0) {
        throw platformError('validation', '缺少主键')
      }
      return this.options.runtime.delete(code, context, id)
    }
    return NOT_HANDLED
  }

  private routePath(request: Request): string {
    // 折叠重复斜杠：Ktor 的路径解析把 `//` 归一成 `/`，182 实测
    // `/admin-api//system/dept/list` 与 `/admin-api/system/dept/list` 同一条路由。
    // 末尾斜杠**不**折叠 —— `/system/dept/list/` 在 JVM 上是 404（实测），
    // 归一成命中会让「前端多拼一个斜杠」这类缺陷在迁移后静默消失。
    const pathname = decodePath(new URL(request.url).pathname).replace(/\/{2,}/g, '/')
    const prefix = this.options.apiPrefix.replace(/\/$/, '')
    if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) {
      // 连 `API_PREFIX` 都不对：JVM 上就是 Ktor 的路由未命中（实测 `/nope` → 404 `请求地址不存在`）。
      throw new RouteNotRegistered()
    }
    return pathname.slice(prefix.length) || '/'
  }

  /**
   * 错误 → 旧信封。
   *
   * **HTTP 状态码恒为 200，业务码在 body 的 `code` 里** —— 这不是偷懒，是 JVM 的
   * 既有协议（`PlatformWeb.kt` 的 `StatusPages` 七个分支里六个都是
   * `call.respond(HttpStatusCode.OK, CommonResult.error(...))`）。
   *
   * 为什么不「顺手改成正确的 HTTP 语义」：`ui-kit` 的 axios 拦截器把非 2xx 走
   * **另一条分支** —— 那里只弹 `请求失败400` 这类通用文案，body 里的
   * `msg`（例如 `请求参数 visible 格式错误`）被整个丢掉。182 上实测
   * `/infra/config/page?visible=1` 是 `http=200 code:400`，前端因此能显示
   * 「请求参数 visible 格式错误」；如果 TS 回 HTTP 400，同一个筛选框的报错
   * 会退化成「请求失败400」，用户与排查者都看不出是哪个参数错了。
   */
  private errorResponse(error: unknown): Response {
    if (error instanceof MethodNotAllowed) {
      // 空体、无 `content-type`：Ktor 的 405 由引擎直接产生，不进 `StatusPages`，
      // 所以既没有信封也没有 JSON 头。加一个信封会让前端以为「有 msg 可展示」。
      return new Response(null, { status: 405 })
    }
    if (error instanceof RouteNotRegistered) {
      return jsonResponse(failureEnvelope(404, error.message), 404)
    }
    if (isBusinessError(error)) {
      // 业务码（`BusinessException`）：HTTP 200 + `body.code` 是那个具体数字。
      // 必须在 `isPlatformError` **之前**判 —— 业务码错误不是平台错误，
      // 但它俩都是「有 `status`/`code` 形状的对象」，顺序写反会让
      // `1002002005` 被 `normalizeError` 归一成 500「服务器内部错误」，
      // 前端就再也分不出「超管不可改」和「服务崩了」。
      return jsonResponse(failureEnvelope(error.code, error.message))
    }
    if (isPlatformError(error)) {
      return jsonResponse(failureEnvelope(error.status as 400 | 401 | 403 | 404 | 409 | 500, error.message))
    }
    const normalized = normalizeError(error)
    return jsonResponse(failureEnvelope(normalized.code, normalized.message))
  }
}


/**
 * 内建端点：认证、个人资料与 runtime CRUD。
 *
 * 这张表与 {@link LegacyHttpApplication.builtinRequest} 的分支必须同步。分开写而不是
 * 从分支里推导，是因为「匹配」发生在解析与读库**之前**，而分支执行在其后；
 * 用一个函数的副作用去算另一件事，会让「先匹配后鉴权」这条次序不可静态核对。
 * 一致性由 `tests/legacy-app.test.ts` 的「声明集合 = 实际能认领的集合」用例守住。
 */
const BUILTIN_ROUTES: readonly LegacyRouteSpec[] = [
  { method: 'GET', path: '/system/captcha/config', anonymous: true },
  { method: 'POST', path: '/system/auth/login', anonymous: true },
  { method: 'POST', path: '/system/auth/refresh-token', anonymous: true },
  { method: 'POST', path: '/system/auth/logout' },
  { method: 'GET', path: '/system/auth/get-permission-info' },
  { method: 'GET', path: '/system/user/profile/get' },
  { method: 'PUT', path: '/system/user/profile/update' },
  { method: 'PUT', path: '/system/user/profile/update-password' },
  { method: 'GET', path: '/runtime-crud/resources' },
  { method: 'GET', path: '/runtime-crud/:code/metadata' },
  { method: 'GET', path: '/runtime-crud/:code/page' },
  { method: 'POST', path: '/runtime-crud/:code/create' },
  { method: 'PUT', path: '/runtime-crud/:code/update' },
  { method: 'DELETE', path: '/runtime-crud/:code/delete' },
]

/**
 * 段边界上的匹配，`:` 前缀的段是单段通配。
 *
 * 不折叠末尾斜杠：`/system/dept/list/` 在 JVM 上是 404（182 实测），折了就变成命中。
 * 长度必须相等，所以这条规则自然生效（末尾空段算一段）。
 */
function pathMatches(pattern: string, path: string): boolean {
  const patternSegments = segmentsOf(pattern)
  const pathSegments = segmentsOf(path)
  if (patternSegments.length !== pathSegments.length) {
    return false
  }
  return patternSegments.every((segment, index) => segment.startsWith(':') || segment === pathSegments[index])
}

/**
 * 拆路径段。
 *
 * `/` 得到空数组（根路径），`/a/b/` 得到 `['a','b','']` —— 末尾空段是故意的，
 * 见 {@link pathMatches}。**不**过滤空段：`/a//b` 在 `routePath` 已经折叠过，
 * 这里再过滤一次会让「末尾斜杠」与「重复斜杠」两条规则各自漏一半。
 */
function segmentsOf(path: string): readonly string[] {
  if (path === '/' || path.length === 0) {
    return []
  }
  const body = path.startsWith('/') ? path.slice(1) : path
  return body.split('/')
}

/**
 * 百分号解码路径 —— **逐段**解码，不是整串。
 *
 * Ktor 的路由匹配跑在解码后的**段**上：182 实测
 * `/admin-api/system/dept/%6cist` 命中的就是 `/system/dept/list`（回 401 而非 404），
 * 而 `/admin-api/system/dept%2Flist` 是 **404** —— 编码的斜杠不会被当成段分隔符，
 * 它只是某一段里的一个普通字符。
 *
 * 所以先按 `/` 切段、再逐段 `decodeURIComponent`：整串解码会把 `%2F` 变成 `/`
 * 从而凭空造出一个段边界。某一段解不开（`%ZZ` / `%E0%A4%A`）时保留该段原文，
 * 交给下游端点自己报 `资源编码非法` —— Ktor 也是这么走的，不在这里抛错。
 *
 * **解码后要把段内的 `/` 再转义回 `%2F`**：这里的路径最终会拼成一个字符串
 * （下游模块都用 `path === '/system/dept/list'` 这种整串比较），段内那个 `/`
 * 拼进去就又成了分隔符 —— 182 实测 `/admin-api/system/dept%2Flist` 在 JVM 上是
 * **404**（编码斜杠不造段边界），而 TS 曾因为这一步回 200/401，等于把一条
 * 不存在的路径认成了 `/system/dept/list`。只转义 `/`、不做整段重编码：
 * 整段重编码会把 `%6cist` 变成 `%6Cist` 之类的另一串，逐段比较就对不上了。
 *
 * `..` 与 `.` 不做归一（Ktor 不归一：`/system/dept/../dept/list` 是 404）。
 * 但 WHATWG `URL` 在**进入这里之前**已经把 `..` 折叠掉了，所以这一条在 TS 侧
 * 实际表现为 401 而不是 404；台账已记账，不为此在适配器里重建原始路径。
 */
function decodePath(path: string): string {
  return path
    .split('/')
    .map((segment) => {
      let decoded: string
      try {
        decoded = decodeURIComponent(segment)
      } catch {
        // 解不开（`%ZZ` / 截断的 UTF-8）就保留原文：让下游按「资源编码非法」报 400，
        // 而不是在这里抛一个用户看不懂的 URIError。
        decoded = segment
      }
      // 段内的 `/` 是**数据**不是分隔符，拼回字符串前必须先转义（见上方注释）。
      return decoded.includes('/') ? decoded.split('/').join('%2F') : decoded
    })
    .join('/')
}

