import { Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import { asRawResponse, isPlatformError, isRawRouteResponse, platformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { KtorUrlDecodeException, ktorDecodeUrlPathPart, parseKtorSearchParams } from '@zjarlin/platform-wire/backend'
import { LEGACY_BODY_SHAPE_ERROR, logRejectedRequest, rawSearchOf, type HttpPlugin } from '@zjarlin/platform-http/backend'
import {
  LEGACY_INVALID_TOKEN_MESSAGE,
  NOT_HANDLED,
  type LegacyRouteModule,
  type LegacyRouteRequest,
  type LegacyRouteSpec,
  type SystemRequestContextResolver,
} from '../shared/index.ts'
import { failureEnvelope, jsonResponse, successEnvelope } from '../backend/envelope.ts'
import type { LegacyBusinessError } from '../backend/legacy-business-error.ts'
import {
  businessError,
  isBusinessError,
  LEGACY_BUSINESS_CODE,
} from '../backend/legacy-business-error.ts'
import { normalizeError } from '../backend/errors.ts'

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
  readonly contexts: SystemRequestContextResolver
  /**
   * 各功能包提供的旧协议路由模块。
   *
   * 适配器本身**不**知道 `/system/area` 有哪些端点：它只做信封、鉴权、错误翻译与分发。
   * 否则每迁一个模块都要改这个文件，适配器就变成所有业务的路由总表，与「一个功能一个包」
   * 直接冲突。按 `routeKey` 最长前缀匹配：`/system/menu` 不会吃掉 `/system/menu/metadata`。
   */
  readonly modules?: readonly LegacyRouteSource[]
  /**
   * 运行期路由来源：每次请求现取。
   *
   * 插件按 Fiber 装载/卸载时，它的 `ApiController` 绑定会随之进/出容器。
   * 适配器不能把第一次 `getAll` 的结果钉死成快照 —— 否则卸载一个插件后，
   * 它的路由仍然留在表里（处理器还在，数据源/服务已经没了），而另一个插件的
   * 路由又必须继续可用。`modulesSource` 让「当前有哪些路由」成为装配层的职责，
   * 适配器只在每次匹配时问一次。传了它就以它为准，`modules` 仅作静态夹具。
   */
  readonly modulesSource?: () => readonly LegacyRouteSource[]
}

/**
 * 适配器接受两种路由来源。
 *
 * - {@link LegacyRouteModule}：早期手写的「声明表 + `if (method && path)` 分支」。
 *   现在所有功能包都已改成 {@link HttpPlugin}，这条形状只剩测试夹具在用；
 *   保留类型是为了让「按声明表分发」这条路径仍被用例钉住。
 * - {@link HttpPlugin}：`new Elysia()` 实现的路由。声明表由实现反查得到，
 *   `handle` 只把命中结果或 {@link NOT_HANDLED} 交回来。
 *
 * 两者在适配器里被归一成同一个内部形状（{@link NormalizedModule}），
 * 所以分发逻辑只有一份 —— 不存在「Elysia 路由走一条、手写路由走另一条」
 * 的双份 404/405/鉴权判定。
 */
export type LegacyRouteSource = LegacyRouteModule | HttpPlugin

/** 把旧 `/admin-api/**` 请求映射到共享认证与 runtime 能力。 */
export class LegacyHttpApplication {
  constructor(private readonly options: LegacyAppOptions) {}

  /**
   * 处理一条 `/admin-api/**` 请求。
   *
   * `clientIp` 是客户端的**套接字对端地址**，由监听器给（`Bun.serve` 的
   * `fetch(request, server)` 里 `server.requestIP(request)`）。适配器不自己去猜：
   * 它拿到的只有一个 `Request`，而 `Request` 上没有这个信息，从请求头拼出来的
   * 是客户端能伪造的值（见 `platform-http` 的 `ROUTE_CLIENT_IP` 四条实测）。
   *
   * 缺省语义：`undefined` = 这个宿主拿不到（进程内用例、桌面壳、CLI），
   * 需要它的事件（写 `system_sms_code.create_ip`）记空串。
   */
  async handleRequest(request: Request, clientIp?: string | null): Promise<Response> {
    // 拒绝路径要记耗时，所以起点在这里而不是在路由层：路由层的 `beforeHandle` 只覆盖
    // 「进了 Elysia」的那一半，而这一层还要覆盖「连 Elysia 都没进」的那一半。
    const startedAt = performance.now()
    // 与路由层同形的路径（剥掉 `API_PREFIX`），只给日志用。算在 `try` 外面：
    // 拒绝路径上拿到的正是「连前缀都不对」这类请求，那时 `routePath()` 只会再抛一次。
    const pathForLog = this.logPathOf(request)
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
      // ② 查询串解码，在**路由命中之后、鉴权之前**。
      //
      // 位置是实测出来的，四个相邻格子互不相同（48099 / 48098 / 48095 三个 JVM
      // 实例一致，2026-12-02）：
      //
      // | 请求 | JVM |
      // | --- | --- |
      // | 路径命中 + 坏 query | **400 请求体缺失…**（不是 401、不是数据） |
      // | 路径未命中 + 坏 query | 404 信封（query 根本没被解） |
      // | 方法不对（静态 405）+ 坏 query | 405 空体 |
      // | 命中 + 坏 query + 无令牌 | **400 请求体缺失…**（不是 401） |
      //
      // 也就是 Ktor 的次序是「路由解析 → （命中的叶子读 `call.request.queryParameters`）
      // → 鉴权」。两条边界都是判据，不能挪：
      //
      // - 挪到 `matchRoute` **之前**：路径未命中 + 坏 query 会从 404 变成 400，
      //   那条 404 是客户端判断「端点存不存在」的唯一信号；
      // - 挪到 `contextOf` **之后**：命中 + 坏 query + 无令牌会从 400 变成 401，
      //   攻击者用 401/400 的差别就能把「端点存在」与「我拼错了 query」分开 ——
      //   而旧协议对这两种情况的回答是同一句 400。
      const query = this.queryOf(request)
      const context = await this.contextOf(request, route)
      // `HEAD` 不只是「匹配到 GET」：Ktor 的 `AutoHeadResponse` 会把它**重派**给
      // 那条 `GET` 的处理器（因此 `HEAD /system/dept/list` 与 `GET` 同状态码、
      // 同 `Content-Length`），最后再把 body 丢掉。只改匹配、不改分派会让
      // `handle` 看到 `method === 'HEAD'` 而返回 `NOT_HANDLED` → 404。
      const isHead = request.method.toUpperCase() === 'HEAD'
      const payload = await this.moduleDispatch(
        isHead ? new Request(request, { method: 'GET' }) : request,
        context,
        path,
        query,
        clientIp,
        // 原始方法要**跟着走**：重派之后处理器看到的是 `GET`，而 HEAD 与 GET 在
        // 协议上确实有不同结果（`/infra/file/content/{id}` + `Range` 时 GET 是 206、
        // HEAD 是 200，`/root/wt-probe/f18.py`）。交给 `HttpPlugin.handle` 的
        // `originalMethod`，由它挂到转发请求的符号上（见 `platform-http` 的
        // `ROUTE_ORIGINAL_METHOD`）—— 不走请求头，那条通道客户端能伪造。
        isHead ? 'HEAD' : undefined,
      )
      /**
       * 字节端点：处理器给的 `Response` 原样交出去。
       *
       * 为什么这一支必须在信封之前：`successEnvelope(new Uint8Array([1,2,3]))` 会
       * 序列化成 `{"0":1,"1":2,"2":3}`，而 `206` / `ETag` / `Content-Range` /
       * `Content-Disposition` 全被丢掉 —— 文件下载与 Range 断点续传整体失效，
       * 而**状态码仍是 200**，前端只会看到「图片裂了」。
       *
       * `HEAD` 仍按 Ktor `AutoHeadResponse` 的形状处理：头保留、体丢掉
       * （`/infra/file/content/{id}` 的 HEAD 在 JVM 上是 `200` + `Content-Length: 20`，
       * 见 `/root/wt-probe/f9.py`）。
       */
      if (isRawRouteResponse(payload)) {
        if (!isHead) return payload.response
        return await headOnlyOf(payload.response)
      }
      /**
       * 文本端点：正文换 `content-type` 后**不套信封**直接交出去。
       *
       * 与上面那支的区别是载荷形状（这里只有 `body` + `contentType`，没有状态码与头），
       * 给的是「正文必须是某种文本格式」的端点 —— 设备 TD 下载（`application/td+json`）
       * 套上 `{code,data,msg}` 就不再是合法 TD 文档。`HEAD` 同样丢体留头。
       */
      const raw = asRawResponse(payload)
      if (raw !== undefined) {
        const responseHeaders = new Headers({ 'content-type': raw.contentType })
        // 与 `jsonResponse` 同一条理由（见 `envelope.ts`）：正文长度只有这里知道，
        // 交出去之后 HEAD 分支造 `body: null` 就再也没人知道了。
        responseHeaders.set('content-length', String(new TextEncoder().encode(raw.body).byteLength))
        const response = new Response(raw.body, { status: 200, headers: responseHeaders })
        if (!isHead) return response
        return await headOnlyOf(response)
      }
      const response = jsonResponse(successEnvelope(payload))
      if (!isHead) {
        return response
      }
      // body 丢掉、头保留（含 `content-length`）：这是 Ktor `AutoHeadResponse` 的形状，
      // 也是 HTTP 对 HEAD 的要求 —— 客户端靠 `content-length` 判断资源大小。
      return await headOnlyOf(response)
    } catch (error) {
      const failure = this.errorResponse(error)
      /**
       * 记一条「没进路由」的访问日志。
       *
       * 这一支里的请求**全都**没进 Elysia：缺令牌 / 令牌失效（`contexts.authenticated()`
       * 抛）、路径没注册（`RouteNotRegistered`）、方法不对（`MethodNotAllowed`）、
       * `tenant-id` 不是整数（`contexts.validate()` 抛）。路由层的三条钩子一个都不会
       * 触发，于是不在这里补一条的话，这几类请求在日志里完全不存在 —— 而它们正是
       * 「为什么 401」「这个地址是不是没迁」要被回答的那几类。
       *
       * 只传**常量文案**：`normalizeError` 刻意不透 `error.message`（`pg` / `fs` 的异常
       * 带连接串与绝对路径），那它就不该出现在日志里 —— 日志与响应必须说同一件事，
       * 否则「用户看到的」与「我们记下的」对不上，排障时会先怀疑日志。
       */
      const reason = rejectionReasonOf(error)
      const code = rejectionCodeOf(error)
      logRejectedRequest({
        request,
        // 与路由层同形：剥掉 `API_PREFIX`。`routePath()` 在 `try` 里抛的就是
        // 「前缀都不对」，所以这里要单独算 —— 算不出来（连 URL 都坏）时留空，
        // 由日志侧回落到原始 pathname。
        ...(pathForLog === undefined ? {} : { path: pathForLog }),
        status: failure.status,
        // 旧协议绝大多数拒绝是 `http=200 + code=401`：只记 HTTP 状态的话日志里全是
        // 200，而排障时问的正是「为什么 401」。两个数字不一致本身就是这个协议的特征。
        ...(code === undefined ? {} : { code }),
        kind: failure.status === 405 ? 'methodNotAllowed' : rejectionKindOf(error),
        ...(reason === undefined ? {} : { reason }),
        durationMs: Math.round(performance.now() - startedAt),
        ...(clientIp === undefined ? {} : { clientIp }),
      })
      // `HEAD` 在**错误路径**上同样要丢正文：Ktor 的 `AutoHeadResponse` 是引擎层
      // 行为，`/nope` 的 404 信封在 JVM 上 `HEAD` 与 `GET` 同头、正文为空。
      // 修前这一支直接把 `errorResponse` 的响应交出去 —— 进程内调用 `HEAD /nope`
      // 会真的拿到那 54 字节信封（真 `Bun.serve` 下被运行时按 HEAD 丢掉，所以
      // 只有进程内才看得见，而桌面壳 / CLI / 契约夹具全走进程内）。
      if (request.method.toUpperCase() !== 'HEAD') return failure
      return await headOnlyOf(failure)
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

  /** 当前路由来源：运行期插件装卸后必须立刻反映到下一次请求。 */
  private moduleSources(): readonly LegacyRouteSource[] {
    return this.options.modulesSource?.() ?? this.options.modules ?? []
  }

  /** 全部已注册路由：各功能包声明，供匹配使用。 */
  private routes(): readonly LegacyRouteSpec[] {
    const specs: LegacyRouteSpec[] = []
    for (const module of this.moduleSources()) {
      for (const route of module.routes) {
        // `HttpPlugin.routes` 的字段比 `LegacyRouteSpec` 少一个 `anonymous?`，
        // 形状已经兼容；这里只做一次显式转换，让「Elysia detail 上的匿名标注
        // 是否真的被适配器读到」在类型上可见，而不是靠结构化子类型悄悄通过。
        specs.push({ method: route.method, path: route.path, ...(route.anonymous === true ? { anonymous: true } : {}) })
      }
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
  private async contextOf(request: Request, route: LegacyRouteSpec): Promise<HttpContext> {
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

  /**
   * 全部分发交给功能包。
   *
   * 这里**没有**内建端点表了：认证、个人中心、设置中心偏好与 runtime CRUD 都已
   * 各自成为 `HttpPlugin`（`system-auth` / `system-user` / `system-runtime-crud`）。
   * 适配器只剩四件事 —— 信封、错误翻译、鉴权次序、404/405 判定。
   *
   * 为什么这件事重要而不只是「搬得干净」：`builtinRequest` 曾经是一串
   * `if (path === … && method === …)`，也就是适配器**知道业务路径**。那让
   * 「一个功能一个包」在此失效，也让 404/405 的判据分裂成两份
   * （`BUILTIN_ROUTES` 静态声明 + 分支实现），只能靠一条用例守同步。
   */
  /**
   * 查询串 —— **Ktor 的两条通道**，并在这里把解码失败翻成 400。
   *
   * `new URL(...).searchParams` 不行：它对坏百分号静默成功（值留成 `%zz`），
   * 而 Ktor 的 `decodeURLQueryComponent` 抛 `URLDecodeException`，被
   * `StatusPages` 的 `BadRequestException` 分支吃成一个 `400
   * 请求体缺失、格式错误或 Content-Type 不受支持`。见 `url-codec.ts` 的对照表。
   *
   * 抛出来的 `KtorUrlDecodeException` **不**往下传：它的 `message` 是 Ktor 的
   * 内部诊断文本（`Wrong HEX escape: %zz, in … at 2`），进信封会让前端拿到一句
   * 没有任何业务含义的话。翻成 `validation` 平台错误，文案逐字对齐 ——
   * 这与「请求体不是 JSON」共用同一句话，不是巧合：Ktor 那边也是同一个
   * `respondRequestBodyError()` 分支（`PlatformWebKt$configurePlatformWeb$5$7`）。
   */
  private queryOf(request: Request): URLSearchParams {
    // `rawSearchOf` 给 `undefined` 表示「这个 URL 里没有查询串」—— Ktor 那边就是
    // 空 `Parameters`，不是「键为 undefined」。`?? ''` 之后的语义与它逐字一致。
    const search = rawSearchOf(request) ?? ''
    try {
      return parseKtorSearchParams(search)
    } catch (error) {
      if (error instanceof KtorUrlDecodeException) {
        throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
      }
      throw error
    }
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
    context: HttpContext,
    path: string,
    query: URLSearchParams,
    clientIp: string | null | undefined,
    originalMethod?: string,
  ): Promise<unknown> {
    const modules = this.moduleSources()
    const candidates = modules
      .filter((module) => path === module.routeKey || path.startsWith(`${module.routeKey}/`))
      .sort((left, right) => right.routeKey.length - left.routeKey.length)
    // `context` 两种来源都要传，但传法不同：
    // - 手写模块（`LegacyRouteModule`）直接放进入参对象；
    // - Elysia 应用（`HttpPlugin`）交给 `defineHttpPlugin`，由它挂到转发的 `Request`
    //   符号上再 `.derive()` 出来（`app.handle(request, extra)` 的第二个参数
    //   不会出现在处理器里 —— 实测过，那条通道是静默失效的）。
    //
    // 为什么必须传：Elysia 的 `beforeHandle` 排在请求体解析**之后**（实测无令牌 +
    // 坏 JSON 得到 `JSON Parse error`），所以鉴权不能放进路由内部；它在这里做完，
    // 路由只消费结果。少了这一步，`requirePrincipalOf` 永远拿到空主体，
    // 每个受保护端点都会变成 401。
    const legacyInput: LegacyRouteRequest = { request, context, path, query }
    for (const module of candidates) {
      const result = isHttpPlugin(module)
        ? await module.handle({
          request,
          path,
          query,
          context,
          ...(clientIp === undefined ? {} : { clientIp }),
          ...(originalMethod === undefined ? {} : { originalMethod }),
          // `exactOptionalPropertyTypes` 下不能显式传 `undefined`，所以用展开。
        })
        : await module.handle(legacyInput)
      if (result !== NOT_HANDLED) {
        return result
      }
    }
    // 没有模块认领 → 等价于 Ktor 里没注册过这条路由。
    throw new RouteNotRegistered()
  }

  /**
   * 给日志用的路径：能剥掉 `API_PREFIX` 就剥，剥不掉就留原样。
   *
   * 为什么必须与路由层同形：同一条 `GET /admin-api/system/dept/list`，进了路由的那次
   * 在日志里记的是 `/system/dept/list`（路由实例的 `prefix` 是 `/system/dept`）。
   * 若这里记完整 URL，「按 path 分组数请求」会得到两批互不相交的键 —— 而**这种分裂
   * 不会报错**，只是让「这个端点被调了多少次」永远少一半。
   *
   * 为什么不复用 {@link routePath}：那个函数对「前缀不对」抛 `RouteNotRegistered`，
   * 而这里正在记录的恰恰是这类请求。也不做 `/` 折叠与解码：日志要记的是**客户端
   * 发的那个串**，归一化只服务于路由匹配，混用会让「多一个斜杠」这类缺陷在日志里消失。
   */
  private logPathOf(request: Request): string | undefined {
    let pathname: string
    try {
      pathname = new URL(request.url).pathname
    } catch {
      return undefined
    }
    const prefix = this.options.apiPrefix.replace(/\/$/, '')
    if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) return pathname
    return pathname.slice(prefix.length) || '/'
  }

  private routePath(request: Request): string {
    // 折叠重复斜杠：Ktor 的路径解析把 `//` 归一成 `/`，182 实测
    // `/admin-api//system/dept/list` 与 `/admin-api/system/dept/list` 同一条路由。
    // 末尾斜杠**不**折叠 —— `/system/dept/list/` 在 JVM 上是 404（实测），
    // 归一成命中会让「前端多拼一个斜杠」这类缺陷在迁移后静默消失。
    //
    // 解码失败在这里就翻成 400：Ktor 的 `RoutingResolveContext.parse()` 对每个
    // 路径段调 `decodeURLPart`，抛 `URLDecodeException` → `BadRequestException`
    // → `StatusPages` 的同一个 `respondRequestBodyError()` 分支。所以
    // `/admin-api/anything%zz` 在 JVM 上**不是 404**，是 400，且与路径是否存在无关
    // （实测 `/admin-api/nonexistent%zz`、`/nope%zz` 都是这条）。
    let pathname: string
    try {
      pathname = decodePath(new URL(request.url).pathname)
    } catch (error) {
      // 路径段解不开 → 与 Ktor 的 `BadRequestException` 同一条 400。
      // 注意这条**先于**「前缀不对」：实测 `/nope%zz` 在 JVM 上是 400 而不是 404，
      // 因为 `RoutingResolveContext.parse()` 在进路由树之前就把整条路径拆完了。
      if (error instanceof KtorUrlDecodeException) {
        throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
      }
      throw error
    }
    pathname = pathname.replace(/\/{2,}/g, '/')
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
      //
      // `content-length: 0` 显式写出来：JVM 线上就是 `Content-Length: 0`
      // （182 实测），真 `Bun.serve` 自己也会写一个 `0`，但**进程内**不写 ——
      // 而桌面壳 / CLI / 契约夹具全走进程内，于是同一个响应在两条通道上
      // 一个说 `0`、一个说 `null`。显式写让两边同源。
      return new Response(null, { status: 405, headers: { 'content-length': '0' } })
    }
    if (error instanceof RouteNotRegistered) {
      return jsonResponse(failureEnvelope(404, error.message), 404)
    }
    // 从 Elysia 路由回来的业务码错误：那边只回 `Response`，`instanceof` 身份
    // 已经失效，所以按 `LEGACY_BUSINESS_CODE` 符号**重建**一个真正的
    // `LegacyBusinessError`。不重建的后果是 `1002002005` 被下面的
    // `normalizeError` 归一成 500「服务器内部错误」（实测过）。
    const reconstructed = businessErrorOf(error)
    if (reconstructed !== undefined) {
      return jsonResponse(failureEnvelope(reconstructed.code, reconstructed.message))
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
 * 拒绝原因的分类（日志里的 `errorKind`）。
 *
 * 与 {@link errorResponse} 的分支**一一对应**，但用的是日志侧的词汇：
 * `routeMiss` / `methodNotAllowed` 是适配器自己的两种失败，`authentication` 等是
 * 平台错误的 `kind`。不复用 `errorResponse` 的返回值：那个函数返回 `Response`，
 * 从 `Response` 反推分类等于让日志依赖响应形状 —— 而响应形状是给客户端的契约
 * （它随时可能变），耦合会把「改一个响应」变成「悄悄改了日志口径」。
 */
function rejectionKindOf(error: unknown): string {
  if (error instanceof RouteNotRegistered) return 'routeMiss'
  if (error instanceof MethodNotAllowed) return 'methodNotAllowed'
  if (isBusinessError(error)) return 'business'
  if (isPlatformError(error)) return error.kind
  return 'unknown'
}

/** 404 / 500 这两个信封码是旧协议的常量，不另编一份「语义化」名字。 */
const LEGACY_NOT_FOUND_CODE = 404
const LEGACY_SERVER_ERROR_CODE = 500

/**
 * 信封里的业务码（`body.code`）。
 *
 * 与 {@link errorResponse} 的分支逐个对齐：405 没有信封，所以没有码；业务码错误给
 * 那个具体数字（例如 `1002002005`）；平台错误给它的 `status`；兜底的未知异常给 500。
 * **不从 `Response` 读**：体已经吐给客户端了，再读一次等于为了日志把响应复制一遍。
 */
function rejectionCodeOf(error: unknown): number | undefined {
  if (error instanceof MethodNotAllowed) return undefined
  if (error instanceof RouteNotRegistered) return LEGACY_NOT_FOUND_CODE
  if (isBusinessError(error)) return error.code
  if (isPlatformError(error)) return error.status
  return LEGACY_SERVER_ERROR_CODE
}

/**
 * 日志里的原因文案：只给**本来就是常量**的那些。
 *
 * `RouteNotRegistered` 的文案就是客户端看到的那句 `请求地址不存在`；业务码与平台
 * 错误的文案本来就是给用户看的。兜底的未知异常一律不给 —— 它的 `message` 可能带
 * 连接串，而 `errorResponse` 对外也只说 `服务器内部错误`。日志与响应说同一句话是
 * 刻意的：「用户看到的」与「我们记下的」不一致时，排障会先怀疑日志。
 */
function rejectionReasonOf(error: unknown): string | undefined {
  if (error instanceof RouteNotRegistered) return error.message
  if (isBusinessError(error)) return error.message
  if (isPlatformError(error)) return error.message
  return undefined
}

/**
 * 把「带业务码符号的普通 Error」还原成 {@link LegacyBusinessError}。
 *
 * 这条路径只有一处来源：功能包用 `new Elysia()` 实现的路由在抛业务码错误时，
 * 错误对象要穿过 `platform-http` 的 `onError`（序列化进响应载荷）再回来，
 * 原来的类身份丢了，只剩符号。
 *
 * 只认符号、不认 `code` 字段：`pg` 的 `error.code = '23505'` 是 SQLSTATE，
 * 按字段判会把它塞进 `body.code` 变成 `23505` —— 一个数据库错误变成了业务码。
 */
function businessErrorOf(error: unknown): LegacyBusinessError | undefined {
  if (error === null || typeof error !== 'object') return undefined
  const code = (error as Record<symbol, unknown>)[LEGACY_BUSINESS_CODE]
  if (typeof code !== 'number') return undefined
  return businessError(code, error instanceof Error ? error.message : String(error))
}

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
 * 所以先按 `/` 切段、再逐段解码：整串解码会把 `%2F` 变成 `/` 从而凭空造出一个
 * 段边界。
 *
 * 解码器是 `ktorDecodeUrlPathPart`（`platform-http/url-codec.ts`），**不是**
 * `decodeURIComponent`。两者在「解出来的字节不是合法 UTF-8」上正好相反：
 * `%E0%A4` 在 Ktor 上解成 U+FFFD 并成功，在 `decodeURIComponent` 上抛错。
 *
 * 解不开（`%ZZ` / `%` / `%2`）时**抛**，不保留原文：Ktor 的
 * `RoutingResolveContext.parse()` 抛 `URLDecodeException` → `BadRequestException`
 * → `StatusPages` 的 `respondRequestBodyError()`，也就是一个
 * `400 请求体缺失、格式错误或 Content-Type 不受支持`。这条判据与「路径存在与否」
 * 无关（实测 `/admin-api/nonexistent%zz` 也是它），所以必须在这一层抛。
 *
 * ## 历史：`资源编码非法` 是迁移时凭空写出来的
 *
 * 早先这里写「解不开就保留原文，交给下游报 `资源编码非法`」。那句话在 Kotlin
 * 冻结源里**一处都不存在**（`grep -rn 资源编码非法` 在 `okm-lib` 上零命中），
 * 而 JVM 对这类请求的真实回答是上面那条 400。也就是说：这句文案与其说是
 * 「对齐旧协议」，不如说是把一个自造的判据当成旧协议写进了两处注释与三条用例。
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
    .map((segment) => ktorDecodeUrlPathPart(segment))
    .map((decoded) => {
      // 段内的 `/` 是**数据**不是分隔符，拼回字符串前必须先转义（见上方注释）。
      // `%` 同理：这里是**一次解码之后**的中间态，直接 `join('/')` 把它拼成
      // `/a%zz/metadata` 之后，下游任何一处再做一次 `decodeURIComponent` /
      // Ktor 解码都会把它当坏转义 —— 实测 JVM `/runtime-crud/%25zz/metadata`
      // 是 `404 资源不存在`（段是字面量 `%zz`），而这里若留成裸 `%`，
      // 路由层的 `resourceCodeOf` 会再解一次并报 400。
      // `%` 先转、`/` 后转：反过来的话上一步生成的 `%2F` 会被 `%` 那一步再编码成
      // `%252F`，段就永远解不回 `/`。
      return decoded
        .split('%').join('%25')
        .split('/').join('%2F')
    })
    .join('/')
}

/**
 * 判一个来源是不是 `HttpPlugin`。
 *
 * 判据是 `handle` 的**声明**而不是 instanceof：适配器在 `system-api`（下层），
 * `HttpPlugin` 是 `platform-http` 的接口，两者都不该互相 import 实现类。
 * 用 `routes` 是不是数组来判：手写模块的 `routes` 也有，但它的 `routeKey`
 * 与 `handle` 签名不同 —— 真正能区分的是 `handle` 的参数个数（`HttpPlugin` 收
 * 一个对象，手写模块也收一个对象），所以取「有没有 `routeKey` 且 `routes`
 * 元素带 `method`/`path`」并不够。
 *
 * 唯一稳定的判据是对象上有没有 `isHttpPlugin` 标记 —— 由 `defineHttpPlugin`
 * 写入。缺了它就只能靠 `instanceof` 或参数形状猜，两者都会在某一侧静默失效。
 */
function isHttpPlugin(module: LegacyRouteSource): module is HttpPlugin {
  return (module as { __routeApp?: unknown }).__routeApp === true
}

/**
 * 把一条「`GET` 的响应」翻成 `HEAD` 该有的响应：**头照带，正文丢掉**。
 *
 * ## 为什么不能直接 `new Response(null, { headers })`
 *
 * 那是修前的写法，它有两个在真 `Bun.serve` 下看不见、只在进程内调用时现形的缺陷：
 *
 * 1. **长度丢了**。`body: null` 让运行时把 `content-length` 算成 `0`（实测），
 *    而 JVM 的 `AutoHeadResponse` 保留 `GET` 的长度。所以生产者必须自己写这个头
 *    （见 `envelope.ts` 的 `jsonResponse`），这里只负责**照抄**。
 * 2. **流没有取消**。正文可能是一条 `ReadableStream`（两条 SSE：上传进度与装配
 *    事件流）。丢掉它而不 `cancel()`，流里的 `setInterval` 会一直跑 —— 实测
 *    （`/tmp/pg.ts`）：一次 `HEAD` 之后 200 ms 内 `tick` 了 9 次，
 *    `cancel` 计数是 `0`。每个 `HEAD` 都在服务端留一个永不停止的定时器。
 *
 * ## 为什么长度要搬成新值而不是原样留
 *
 * 头照抄即可 —— 但 `body: null` 时运行时不会替你抹掉 `content-length`
 * （实测 `content-length: 5` + `null` 体，线上仍是 `5`），所以「照抄」是安全的。
 * 反过来 `content-length` 缺席时也不补 `0`：405 空体那条在 JVM 上是
 * `Content-Length: 0`，由运行时自己写（实测线上确实是 `0`），补一遍只会让
 * 进程内断言与线上值来自两个来源。
 */
async function headOnlyOf(response: Response): Promise<Response> {
  if (response.body !== null) {
    // 取消而不是「读空」：`arrayBuffer()` 在无限流上会永久挂住。
    // `cancel()` 也可能抛（流已经 errored），这里吞掉 —— 一条已经结束的流
    // 取消失败不该让整条请求变成 500，而它后面没有任何可补救的动作。
    await response.body.cancel().catch(() => undefined)
  }
  return new Response(null, { status: response.status, headers: response.headers })
}


/** 旧协议 HTTP 适配器工厂；生命周期归宿主，构造知识归适配层。 */
export const LEGACY_HTTP_APPLICATION_FACTORY: ServiceToken<LegacyHttpApplicationFactory> =
  Symbol.for('zjarlin.system-api.legacy-http-application-factory') as ServiceToken<LegacyHttpApplicationFactory>

@Single(LEGACY_HTTP_APPLICATION_FACTORY)
export class LegacyHttpApplicationFactory {
  create(options: LegacyAppOptions): LegacyHttpApplication {
    return new LegacyHttpApplication(options)
  }
}
