import { Elysia, type AnyElysia } from "elysia"

/**
 * 重新导出 `AnyElysia`：功能包写「循环注册多条路由」的辅助函数时需要它
 * （`let app: AnyElysia = …` 逐步 `.get()`），而从 `elysia` 直接 import 会让
 * 每个功能包各自依赖一次 Elysia —— 本层是唯一该知道 Elysia 存在的地方。
 */
export type { AnyElysia }

import { isPlatformError } from "../shared/index.ts"

/**
 * 「这条请求不归本模块处理」的哨兵。
 *
 * 与 `@zjarlin/system-api` 的 `NOT_HANDLED` 是**同一个符号**
 * （`Symbol.for("zjarlin.platform-http.not-handled")`）：路由模块在上层包里，
 * 但「没命中」这个信号必须由平台层定义 —— 否则 `system-api` 与功能包各自
 * `Symbol()` 一个，`===` 永远为假，于是每条请求都被当成「已处理」。
 */
export const NOT_HANDLED: unique symbol = Symbol.for("zjarlin.platform-http.not-handled")

/** 错误回传标记：`onError` 把「什么错」原样带回，不在这里决定 HTTP 语义。 */
export const ROUTE_ERROR_MARK = "__zjarlinRouteError"

/**
 * 把「已鉴权的调用上下文」从适配器带进 Elysia 处理器的挂载点。
 *
 * 为什么不走 `app.handle(request, { ... })` 的第二个参数：实测该参数**不会**出现在
 * 处理器的 `context` 里（`(ctx) => Object.keys(ctx)` 只有 `set/store/request/path/
 * qi/error/status/redirect/route/body/params/query/headers/cookie` 十四项），
 * 于是「传进去」与「丢掉」在运行时完全同形 —— 一个静默失效的通道。
 *
 * 挂在 `Request` 上是被实测支持的：`app.handle()` **不复制** 请求对象
 * （`ctx.request === 传入的那个` 为 `true`，`Object.isExtensible` 也为 `true`），
 * 所以 `defineRouteApp` 用 `.derive()` 在这个符号上取值，处理器就能拿到主体。
 */
export const ROUTE_CONTEXT: unique symbol = Symbol.for("zjarlin.platform-http.route-context")

/**
 * 客户端发来的**原始请求体文本**（已按 UTF-8 解出、**未**解析）。
 *
 * 为什么除了 Elysia 的 `body` 还要留一份原文：旧协议里同一个请求体有**两条**
 * 解析路径，判据还不同 ——
 *
 * - `call.receive<T>()`（`change-parent` / `move` / `catalog/sync`）：只认
 *   `application/json`，`text/plain` + 合法 JSON 也是 400；字面量 `null` 也是 400。
 * - `call.receiveText()` + 自己 `readValue`（`list-by-condition`）：不看
 *   Content-Type，空体 / 空白体 / 字面量 `null` 都当「不带条件」。
 *
 * Elysia 的 `body` 分不出这两条：`text/plain` 下它是**字符串**、`null` 下是
 * `null`，两者都能被误读成「合法值」。原文能分 —— 所以留一份。
 */
export const RAW_BODY: unique symbol = Symbol.for("zjarlin.platform-http.raw-body")

/**
 * 「这个错误带业务码」的标记符号。
 *
 * 两件事都靠它：`defineRouteApp` 用它**认出**带业务码的错误（Elysia 的 `onError`
 * 里拿到的就是原始 JS 错误对象），适配器用它**重建**业务码错误。
 *
 * 不用「有没有 `code` 字段」判：第三方库的带 `code` 错误会被误伤
 * （`pg` 的 `error.code = '23505'` 是 SQLSTATE，塞进 `body.code` 会变成 `23505`）。
 * 符号不会被序列化、也不会被 `Object.assign` 顺手带上，语义是明确的「这是业务码」。
 */
export const ROUTE_BUSINESS_CODE: unique symbol = Symbol.for(
  "zjarlin.platform-http.business-code",
)

/**
 * 由 `onError` 塞进响应体的错误载荷。
 *
 * 与 `PlatformErrorLike` 同形，外加一个**可选的业务码**。
 *
 * 为什么要带业务码：旧协议里除了四类平台错误，还有一类「HTTP 恒 200、`body.code`
 * 是具体业务码」的错误（Kotlin `BusinessException`，例如
 * `1002002005 超级管理员角色不允许修改`）。它由 `system-api` 的
 * `LegacyBusinessError` 承载，而那个类的身份靠 `instanceof` 判定。
 *
 * 穿过 Elysia 时对象必然被序列化（Elysia 只回 Response），`instanceof` 一定失效。
 * 若不显式带一个标记，这一路只能还原成通用 `Error`，于是 `1002002005` 被
 * 归一成 500「服务器内部错误」—— 前端就再也分不出「超管不可改」和「服务崩了」。
 * 实测就是这条：`PUT /system/role/update {id:1}` 从 200/1002002005 变成 200/500。
 */
interface RouteErrorPayload {
  readonly kind: string
  readonly status: number
  readonly message: string
  /** 业务码（Kotlin `BaseException.code`）；只有业务码错误才有。 */
  readonly businessCode?: number
}

/**
 * 「路由没命中」的专用 kind。
 *
 * 必须与 `notFound`（资源查不到）分开：旧协议对它们给的是**两种**响应
 * ——「路径不存在」是 404 信封 +`请求地址不存在`，「资源查不到」是 200 信封 +
 * `code: 404` +`请求资源不存在`。合成一种会让「端点没迁」看起来像「数据被删了」。
 */
const ROUTE_MISS_KIND = "routeMiss"

/** 一条路由在模块声明里的语义标注。 */
export interface RouteMeta {
  /** 允许匿名访问；缺省表示必须先有主体。 */
  readonly anonymous?: boolean
}

/**
 * 一个功能包的后端路由。
 *
 * 为什么包一层而不是直接暴露 `Elysia`：
 *
 * 1. **路由表由实现推导，不手抄。** `app.routes` 是 Elysia 自己的注册结果，用它反查
 *    `(方法, 路径)` 就不存在「声明了没实现」/「实现了忘了声明」这一整类缺陷 ——
 *    旧设计里这张表只能靠用例守（`system-api` 的「声明集合 = 能认领的集合」）。
 * 2. **HTTP 语义留在唯一的协议适配器里。** Elysia 的 404 同时覆盖「路径不存在」与
 *    「路径存在但方法不对」，而旧协议对这两者给出**不同**响应（404 信封 / 405 空体）。
 *    本层只把 404 翻成 {@link NOT_HANDLED} 交回给适配器，由它按声明表判 405。
 * 3. **不绑定 Bun。** 只用 `app.handle(Request): Promise<Response>`，同一个 app
 *    既能挂 `Bun.serve`，也能在浏览器里当内存处理器跑（单机不分离交付）。
 */
export interface RouteApp<Context extends RouteCallContext = RouteCallContext> {
  /**
   * 形状标记，供上层适配器用 `=== true` 判「这是 Elysia 路由」。
   *
   * 为什么需要它：适配器在 `system-api`（下层包），本接口在 `platform-http`，
   * 两者都不该 import 对方的实现类，所以 `instanceof` 用不了；而 `routeKey` /
   * `routes` / `handle` 这三个成员，手写模块也有 —— 按成员推断会把两种来源
   * 混成一条分支，然后其中一种静默拿到另一种的调用约定。
   */
  readonly __routeApp: true
  /** Elysia 前缀，例如 `/system/area`；与 Kotlin `Controller.routeKey` 逐字一致。 */
  readonly routeKey: string
  /** 本模块真实注册过的全部 `(方法, 路径)`，路径已含前缀。 */
  readonly routes: readonly RouteSpec[]
  /**
   * 处理一条请求。
   *
   * `path` 是**已去掉 API 前缀**的路径（`/system/area/tree`）与已解析的 `query`；
   * 传这两个而不是让本层再切一次，是因为适配器已经算过一遍，再算一次就会有两份
   * 「前缀怎么切」的实现，而它们一定会漂移。
   */
  handle(input: RouteAppRequest<Context>): Promise<unknown | typeof NOT_HANDLED>
}

/**
 * 交给 {@link RouteApp.handle} 的一次请求。
 *
 * `Context` 泛型只服务于一个目的：让**功能包**能把自己的完整上下文类型传进来，
 * 而不是被迫在路由层做类型断言。
 *
 * 本层只声明它会用到的两个字段（{@link RouteCallContext}），因为
 * `platform-http` 不该反向依赖 `system-api` 的 `LoginPrincipal`（那个类型带
 * `roles` / `permissions` / `userType`，是上层协议的一部分）。但功能包的
 * `handle` 要把上下文原样交给 service，而 service 的参数类型是完整的
 * `CallContext` —— 若这里锁死成窄类型，每个功能包都得写一次 `as CallContext`，
 * 那正是「用断言绕过类型检查、把错误推到运行时」的形态。
 */
export interface RouteAppRequest<Context extends RouteCallContext = RouteCallContext> {
  readonly request: Request
  /** 去掉了 API 前缀的路径，例如 `/system/area/tree`。 */
  readonly path: string
  /** 原始查询串（未重新编码）。 */
  readonly query: URLSearchParams
  /**
   * 已鉴权的调用上下文。
   *
   * **由适配器在分发之前解析好**，不是路由自己从 `Authorization` 头里解——
   * 旧协议的次序是「路由匹配 → 鉴权 → 参数解析 → 实现」，而 Elysia 的
   * `beforeHandle` 排在**请求体解析之后**（实测：无令牌 + 坏 JSON 直接得到
   * `JSON Parse error`，`beforeHandle` 根本没跑）。把鉴权放进 Elysia，
   * `POST /system/dept/create` 带坏 JSON 会从 JVM 的 401 变成 400，
   * 错误文案因此泄露「这个端点存在」。
   *
   * 所以鉴权留在适配器（它天然在分发之前），路由只消费结果。
   * 处理器可以用 {@link requirePrincipalOf} 取主体，读库/读请求体都在其后。
   */
  readonly context: Context
}

/**
 * 路由可见的调用上下文。
 *
 * 只声明路由真的会用的两个字段，不 import `system-api` 的类型 —— 那会让
 * `platform-http` 反向依赖上层包。结构上它是 `CallContext` 的子集，适配器
 * 直接把自己的上下文传进来即可。
 */
export interface RouteCallContext {
  readonly principal?: { readonly userId: number; readonly tenantId?: number | null } | null | undefined
  readonly visitTenantId?: number | null | undefined
}

/** 一条已注册路由：一个元素只表达**一个方法**（详见 `system-api` 的同名说明）。 */
export interface RouteSpec {
  readonly method: string
  readonly path: string
  readonly anonymous?: boolean
}

/**
 * Elysia 在**没有 `window` 的宿主**里默认走 AOT：把整棵路由树编译成一个函数。
 *
 * 单机不分离交付时应用跑在浏览器里，AOT 产物是 `new Function(...)`，
 * 会被任何带 `script-src 'self'` 的 CSP 直接拦下（实测：AOT + CSP → 抛
 * `Evaluating a string as JavaScript violates ...`；非 AOT 同场景 200）。
 * 所以这里固定 `aot: false`，把「能否在浏览器里跑」变成编译期事实而不是部署期惊喜。
 *
 * 代价：非 AOT 的 `HEAD` 不再自动派生自 `GET`（实测 `HEAD` → 404）。
 * 旧协议的 `HEAD` 语义本来就由适配器负责（它把 `HEAD` 重派给 `GET` 再丢 body），
 * 本层不依赖 Elysia 的派生行为，因此没有功能损失。
 */
const ELYSIA_OPTIONS = { aot: false } as const

/**
 * 建一个功能包的路由。
 *
 * ```ts
 * export function areaRouteApp(area: AreaApi): RouteApp {
 *   return defineRouteApp("/system/area", (app) => app
 *     .get("/tree", ({ query }) => area.tree(query.keyword))
 *     .get("/get-by-ip", ({ query }) => area.nameByIp(query.ip)))
 * }
 * ```
 *
 * `configure` 收到的是**已带前缀**的实例：写路径时不重复写 `/system/area`，
 * 而 `app.routes` 拿到的是含前缀的完整路径，两边不会出现「一处带前缀一处不带」。
 */
export function defineRouteApp<Context extends RouteCallContext = RouteCallContext>(
  routeKey: string,
  /**
   * 收到的是 `AnyElysia` 而不是 `Elysia<"", …>`。
   *
   * Elysia 的类型是**链式累积**的：`.get()` 返回的实例在 `Routes` 泛型上多一项，
   * 于是 `(app: Elysia) => Elysia` 这种写法要求「每加一条路由都回到空类型」，
   * 在 `exactOptionalPropertyTypes` 下直接编译失败（实测 TS2375，报的是
   * `onStart` 不兼容 —— 真正的原因是整串泛型不匹配）。
   * `AnyElysia` 是官方给出的「任意累积结果」类型，用它就能把
   * 「用户的链式写法」与「本层只关心 handle/routes」这两件事分开。
   */
  configure: (app: AnyElysia) => AnyElysia,
  /**
   * **尚未实现、但必须出现在路由表里**的端点。
   *
   * 为什么需要它：旧协议里「路由匹配 → 鉴权 → 参数解析 → 实现」是四个**独立**步骤，
   * 未迁移的端点仍然是一条真实路由，匿名访问得到 401、带令牌访问得到 404
   * （「端点没迁」）。如果它们干脆不在路由表里，匿名探测就会拿到 404，
   * 于是外部能靠 401/404 的差别把「哪些端点还没迁」读出来 —— 这是原设计明令禁止的
   * （见 `system-api` 的 `LegacyRouteModule.routes` 注释）。
   *
   * `defineRouteApp` 从 `app.routes` 反查实现，反查不到未实现的东西，
   * 所以这类端点只能显式补。它不是「声明表」的复活：已实现的端点一律由代码推导，
   * 两边不会漂移；这里只列**确定没有实现**的那些，且每条都配一个用例证明
   * 它确实回 `NOT_HANDLED`（否则就变成「声明了但既没实现也没报错」）。
   */
  reserved?: readonly RouteSpec[],
): RouteApp<Context> {
  assertRouteKey(routeKey)
  const app = configure(
    new Elysia({ ...ELYSIA_OPTIONS, prefix: routeKey })
      /**
       * 把「适配器已经算好的两样东西」暴露给处理器。
       *
       * `as: "global"`：`defineRouteApp` 之后再 `use()` 进来的子应用也要能拿到，
       * 而不是只有本实例直接注册的那几条。实测 `onAfterHandle` 等 hook 对
       * `use()` 进来的子应用生效，`derive` 同理。
       *
       * 取值来源是挂载在 `Request` 上的两个符号（见 {@link ROUTE_CONTEXT} /
       * {@link RAW_BODY}）。取不到时给 `null` / `""` 而不是抛错：功能包的用例
       * 会直接调 `handle`（不经过适配器）并自己传 `context`，那条路径上
       * 由 {@link defineRouteApp} 在转发前挂好符号；真取不到说明装配缺陷，
       * 此时 `requirePrincipalOf` 会给 401，同样不会静默放行。
       */
      .derive({ as: "global" }, ({ request }) => ({
        context: (request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] as
          | RouteCallContext
          | undefined,
        rawBody: ((request as unknown as Record<symbol, unknown>)[RAW_BODY] as string | undefined) ?? "",
      }))
      .onError(
      ({ code, error, set }) => {
        // `code` 在「handler 抛了未分类异常」时是 `undefined`（实测），
        // 类型上也如实是 `string | number | undefined`，这里只做归一。
        const payload = errorPayloadOf(typeof code === "string" ? code : undefined, error)
        // 状态码恒为 200：旧协议把业务码放在信封 `code` 里，HTTP 恒 200
        // （见 `system-api` 的 `errorResponse`）。这里不打日志、不翻译文案，
        // 只把错误原样带回调用方 —— 决定对外形状的是适配器，不是路由。
        set.status = 200
        return { [ROUTE_ERROR_MARK]: payload }
      },
    ),
  )

  return {
    __routeApp: true,
    routeKey,
    routes: mergeRoutes(routesOf(app), reserved ?? []),
    async handle({ request, path, query, context }: RouteAppRequest<Context>) {
      // 原始查询串**原样**转发，不重新序列化。
      //
      // 这一步不是省事：`new URLSearchParams(query.toString())` 会重新编码，
      // `+` / 空格 / 重复键顺序都可能变；而旧协议对重复键有**硬语义**
      // （`legacySingleParameter` 在 `?pageNo=2&pageNo=1` 时抛 400，
      // 182 逐条实测过）。让 Elysia 从同一个串里自己解析，两边看到的就是同一份。
      const search = rawSearchOf(request) ?? query.toString()
      /**
       * 请求体：**原字节读出来再交给 Elysia 解析**，而不是把「已解析的 JSON 值」
       * 重新序列化。
       *
       * 上一版走的是后者（`JSON.stringify(body)` + `content-type: application/json`），
       * 它有一个只在异常输入下才暴露的缺陷：**读不出字节就等于改掉了请求**。
       *
       * | 客户端发的 | 上一版转发的 | 处理器看到 | JVM |
       * | --- | --- | --- | --- |
       * | 无体 + `content-type: application/json` | 空 JSON 体 | `JSON Parse error: Unexpected end of JSON input` → 被归成 500 | 400 |
       * | `content-type: text/plain` + 合法 JSON | 改写成 `application/json` | 得到**对象**，看不出「Content-Type 不受支持」 | 400 |
       * | 字面量 `null` | `null` | 同上（`null` 与「没体」同形） | 依端点而定 |
       *
       * 所以这里改成「把原字节读出来、用原字节重建请求」：Content-Type 原样保留、
       * 字节原样保留，Elysia 的解析结果与真实服务端收到的一致；同时把原文挂到
       * `Request` 的 {@link RAW_BODY} 符号上，处理器要复刻 `receive<T>()` 与
       * `receiveText()` 两条不同判据时不必再读一次流（读过会 `Body already used`）。
       *
       * 流只能用一次：这里唯一一次 `arrayBuffer()` 之后，转发出去的是**新建**
       * 的 `Request`，它的 body 来自内存里的字节，不会与外层抢同一个流。
       */
      // 同一 `routeKey` 下可以有多个 RouteApp（旧协议把不同子路径分给不同模块，
      // 例如 `/iot/device` 同时挂着设备目录与装配工作台）。适配器按最长前缀
      // 逐个试，没命中的模块返回 NOT_HANDLED 再试下一个；`readRawBody()` 会消耗
      // 原始 Request 的流，第二个模块于是读到空串，带体的 PUT/POST 被误判成
      // 「请求体缺失」。把原字节缓存到**原始** Request 上：第一个模块读完后，
      // 后续模块复用同一份字节（含空的真实无体请求，用 typeof 判定而不是真值）。
      const carrier = request as unknown as Record<symbol, unknown>
      const cachedRaw = carrier[RAW_BODY]
      const raw = typeof cachedRaw === "string" ? cachedRaw : await readRawBody(request)
      if (typeof cachedRaw !== "string") carrier[RAW_BODY] = raw
      const response = await app.handle(
        forwardedRequest(urlOf(path, search), request, raw, context),
      )

      const text = await response.text()
      if (isNotFound(response, text)) {
        // 交回适配器：它按声明表区分「路径不存在」(404 信封) 与「方法不对」(405 空体)。
        return NOT_HANDLED
      }
      const payload = text.length === 0 ? null : parseJson(text)
      const failure = errorPayloadOfPayload(payload)
      if (failure !== undefined && failure.kind === ROUTE_MISS_KIND) {
        // 交回适配器：它按声明表区分「路径不存在」(404 信封) 与「方法不对」(405 空体)。
        return NOT_HANDLED
      }
      if (failure !== undefined) {
        // 还原成错误对象。两种形状：
        //
        // - 业务码：外层按 {@link ROUTE_BUSINESS_CODE} 重建 `LegacyBusinessError`
        //   （`instanceof` 判定，所以不能用「长着 code 字段的普通 Error」冒充 ——
        //   `pg` 的 `error.code = '23505'` 会被误判成业务码）；
        // - 平台/未知：`platformError()` 的形状就是 `Error & {kind, status}`，
        //   适配器的 `isPlatformError` 只看形状，所以不需要 import 那个工厂。
        if (failure.businessCode !== undefined) {
          throw Object.assign(new Error(failure.message), {
            [ROUTE_BUSINESS_CODE]: failure.businessCode,
          })
        }
        throw Object.assign(new Error(failure.message), {
          kind: failure.kind,
          status: failure.status,
        })
      }
      return payload
    },
  }
}

/**
 * 从 Elysia 实例读出真实注册的路由。
 *
 * `detail` 是 Elysia 唯一的自由元数据槽（OpenAPI 生成器也读它），`anonymous`
 * 放在这里是实测可行的：`app.routes[i].hooks.detail` 原样保留。
 */
function routesOf(app: AnyElysia): readonly RouteSpec[] {
  const specs: RouteSpec[] = []
  for (const route of app.routes) {
    const method = String(route.method).toUpperCase()
    // `ALL` 不是真实方法，是 Elysia 的通配注册；旧协议没有对应语义，明确跳过
    // 而不是猜成 `GET` —— 猜错会让一条本该 405 的请求静默命中。
    if (method === "ALL" || method === "WS") continue
    const detail = (route as { hooks?: { detail?: RouteMeta } }).hooks?.detail
    specs.push({
      method,
      path: route.path,
      ...(detail?.anonymous === true ? { anonymous: true } : {}),
    })
  }
  return specs
}

/** 错误 → 回传载荷。`kind` 决定适配器怎么映射，`status` 只在平台错误上才有意义。 */
function errorPayloadOf(code: string | undefined, error: unknown): RouteErrorPayload {
  // 业务码错误必须在平台错误**之前**判：两者都是「有 status/code 形状的对象」，
  // 顺序写反会让业务码被当成平台错误（`system-api` 的 `errorResponse` 里
  // 也是同一顺序，两处必须一致，否则业务码只在其中一层能活下来）。
  const businessCode = businessCodeOf(error)
  if (businessCode !== undefined) {
    return { kind: "business", status: 200, message: messageOf(error), businessCode }
  }
  if (isPlatformError(error)) {
    return { kind: error.kind, status: error.status, message: error.message }
  }
  if (code === "VALIDATION" || code === "PARSE") {
    // Elysia 的校验失败 → 平台的 `validation`：旧协议的 `请求参数 x 格式错误`
    // 走的就是这一支，报文由 Elysia 给出（带 `property` / `message`）。
    return { kind: "validation", status: 400, message: messageOf(error) }
  }
  if (isBodyParseFailure(error)) {
    // 旧协议对这个场景有固定文案 `JSON 格式非法`（`system-api` 的
    // `jsonObjectBody`），必须映射成 `validation`；否则「请求体写坏了」
    // 会变成 500「服务器内部错误」，用户与排查者都会去查服务端。
    return { kind: "validation", status: 400, message: "JSON 格式非法" }
  }
  if (code === "NOT_FOUND") {
    // **实测**：一旦挂了 `onError`，Elysia 会把「路由没命中」也送进来
    // （handler 是 `Error("NOT_FOUND")`）。这与处理器自己抛的业务 404 是两回事，
    // 所以这里的 `NOT_FOUND` 一律当「路由没命中」交回适配器 —— 业务 404 走的是
    // `isPlatformError` 那一支（`platformError("notFound")`），根本不进这里。
    return { kind: ROUTE_MISS_KIND, status: 404, message: messageOf(error) }
  }
  return { kind: "unknown", status: 500, message: messageOf(error) }
}

/**
 * 认「请求体不是合法 JSON」。
 *
 * **实测的坑**：Elysia 的 `onError` 对**任何**未分类的 handler 异常都给
 * `code: undefined` —— 普通 `throw new Error("boom")` 与 JSON 解析失败在
 * `code` 上完全同形（实测 `Error` / `SyntaxError` / `TypeError` 三者都是
 * `code: undefined`）。所以不能按 `code` 或按 `instanceof SyntaxError` 判：
 * 处理器自己 `throw new SyntaxError(...)` 会被误判成「请求体坏了」，
 * 一个真正的程序缺陷就变成了用户侧 400。
 *
 * 唯一可靠的判据是 Elysia 自己拼的那句前缀（`JSON Parse error: …`，
 * 来自 `Bun` / `JSON.parse` 的解析器包装）。它有版本漂移风险，所以
 * `tests/route-app.test.ts` 用真实坏请求体钉住这条 —— 升级 Elysia 后
 * 这条用例先红，而不是线上先发现。
 */
function isBodyParseFailure(error: unknown): boolean {
  return error instanceof SyntaxError && error.message.startsWith("JSON Parse error")
}

/**
 * 取错误上的业务码；没有就是 `undefined`。
 *
 * 只认 {@link ROUTE_BUSINESS_CODE} 符号 —— `system-api` 的 `LegacyBusinessError`
 * 是唯一会打这个标记的类型，于是「认出业务码」的判据只有一处，
 * 不会与「碰巧带 `code` 字段的第三方错误」混淆。
 */
function businessCodeOf(error: unknown): number | undefined {
  if (error === null || error === undefined) return undefined
  const value = (error as Record<symbol, unknown>)[ROUTE_BUSINESS_CODE]
  return typeof value === "number" ? value : undefined
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 认一个「路由没命中」的响应。
 *
 * Elysia 的默认 404 是**纯文本** `NOT_FOUND`（不是 JSON 信封），据此判定。
 * 同时接受 `status === 404` 的自定义 notFound handler：它给出的若是真实业务
 * 404（处理器里 `set.status = 404` 返回信封），`content-type` 是 JSON，
 * 不会走进这里。
 */
function isNotFound(response: Response, text: string): boolean {
  if (response.status !== 404) return false
  const contentType = response.headers.get("content-type") ?? ""
  return !contentType.includes("json") && text.trim() === "NOT_FOUND"
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    // 处理器返回了字符串（`return "ok"`）：Elysia 原样写出，这里保持字符串。
    return text
  }
}

function errorPayloadOfPayload(payload: unknown): RouteErrorPayload | undefined {
  if (payload === null || typeof payload !== "object") return undefined
  const candidate = (payload as Record<string, unknown>)[ROUTE_ERROR_MARK]
  if (candidate === null || typeof candidate !== "object") return undefined
  const { kind, status, message, businessCode } = candidate as Record<string, unknown>
  if (typeof kind !== "string" || typeof status !== "number" || typeof message !== "string") {
    return undefined
  }
  return typeof businessCode === "number"
    ? { kind, status, message, businessCode }
    : { kind, status, message }
}

/**
 * 造一个仅用于**路由匹配**的绝对 URL。
 *
 * 为什么不用原始 `request.url`：它含 `API_PREFIX`（`/admin-api/...`），而本层的
 * Elysia 实例只带 `routeKey` 前缀。把前缀剥掉的责任在适配器，这里只拿到已剥好的
 * `path`，所以 origin 是什么都无所谓。
 *
 * 为什么不能用 `http://x`：Elysia 内部有 `url.indexOf("/", 11)` 的取路径逻辑，
 * 要求 origin 至少 11 字符（实测 `http://abcd` 起才稳定命中，`http://x` 全部 404）。
 * `http://localhost` 是安全值，也多花不了几个字节。
 *
 * 与原始请求共用同一份 `query`（适配器已解析），不重复解析，也不会因为
 * `+` / `%20` 的差异让两次解析给出不同结果。
 */
function urlOf(path: string, search: string): string {
  return `http://localhost${path}${search.length === 0 ? "" : `?${search}`}`
}

/**
 * 取请求 URL 里那段**未解码**的查询串。
 *
 * 为什么不能用 `new URL(...).searchParams.toString()`：那会重新编码，`+` 与
 * 空格互转、重复键顺序可能变化。旧协议对重复键有可观察语义（见 `handle` 的注释），
 * 转发一份被重新编码的串等于悄悄改掉客户端发来的东西。
 */
function rawSearchOf(request: Request): string | undefined {
  const url = request.url
  const index = url.indexOf("?")
  return index === -1 ? undefined : url.slice(index + 1)
}

/** 前缀必须是绝对路径，否则 Elysia 的 `prefix` 语义会拼出 `//x`。 */
function assertRouteKey(routeKey: string): void {
  if (!routeKey.startsWith("/") || routeKey.length < 2) {
    throw new Error(`platform-http: routeKey 必须是以 / 开头的非空绝对路径，实际为 "${routeKey}"`)
  }
}

/**
 * 复刻 Ktor `call.receive<T>()` 的请求体接收判据。
 *
 * 这是**两条**互不相同的旧协议路径之一，另一条是 {@link receiveTextBody}。
 * 两者不能合并，也不能「先用宽容的、失败再退回严格的」—— 它们对同一个请求
 * 给出不同结果（`text/plain` + 合法 JSON：这条 400，那条 200）。
 *
 * 判据（182 实测，`change-parent` / `move` / `metadata/sync` 三个端点同结果）：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | `application/json` + 对象体 | 接受 |
 * | `application/json;charset=UTF-8` / `APPLICATION/JSON` | 接受（参数段与大小写都容忍） |
 * | 不带 `Content-Type` | **400** |
 * | `text/plain` / `text/json` / `application/vnd.api+json` / `x-www-form-urlencoded` | **400** |
 * | 空体 / 全空白 / 截断 JSON / 尾随垃圾 | **400** |
 * | 字面量 `null` / `[]` / `123` / `"str"` / `true` | **400** |
 *
 * 「`+json` 后缀也算 JSON」这条 RFC 6839 的宽容**不要**加：Ktor 没有它，
 * 加了会让一条 JVM 上 400 的请求在 TS 上 200 —— 而这类分叉只在切后端那天暴露。
 *
 * 失败文案**只有一句**（`PlatformWeb.kt` 的 `respondRequestBodyError()`），
 * 不是 `JSON 格式非法` / `请求必须是 JSON 对象` —— 那两句属于
 * `RuntimeCrudController` 里 `receiveText()` + 手写 `readTree` 的另一条路径。
 */
export function receiveJsonBody(
  raw: string,
  contentType: string | null,
): Readonly<Record<string, unknown>> {
  if (!isJsonContentType(contentType)) {
    throw bodyShapeError()
  }
  if (raw.trim().length === 0) {
    throw bodyShapeError()
  }
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    throw bodyShapeError()
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw bodyShapeError()
  }
  return value as Readonly<Record<string, unknown>>
}

/**
 * 复刻 Ktor `call.receiveText()` + 手写 `readValue` 的接收判据。
 *
 * 与 {@link receiveJsonBody} **三条**相反（182 实测，`list-by-condition` 端点）：
 *
 * - **不看** `Content-Type`（`text/plain` 与完全不带都能正常读）；
 * - 空体 / 全空白 → 视为「不带条件」，**不是**错误；
 * - 字面量 `null` → 同样「不带条件」。
 *
 * 但**不对象**仍是错误，且文案与严格那条不同：
 * `[]` / `123` / `"str"` / `true` → `请求必须是 JSON 对象`；
 * 坏 JSON（尾随垃圾、截断）→ `JSON 格式非法`。
 *
 * 这三条各自都能在 Kotlin 源码里逐字对上（`RuntimeCrudController` 与各控制器里的
 * `receiveText()` 分支），不要因为「都是读 JSON」就合成一个函数。
 */
export function receiveTextBody(raw: string): Readonly<Record<string, unknown>> {
  const trimmed = raw.trim()
  if (trimmed.length === 0 || trimmed === "null") {
    return {}
  }
  let value: unknown
  try {
    value = JSON.parse(trimmed)
  } catch {
    throw platformValidationError("JSON 格式非法")
  }
  if (value === null) {
    return {}
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    throw platformValidationError("请求必须是 JSON 对象")
  }
  return value as Readonly<Record<string, unknown>>
}

/**
 * 复刻旧协议的 `request.json()` 判据（第三套，与上面两个都不同）。
 *
 * 三条通道各自对应一类端点，**不能合并**：
 *
 * | 通道 | Content-Type | 空体/空白 | 字面量 `null` | 非对象 |
 * | --- | --- | --- | --- | --- |
 * | {@link receiveJsonBody}（`receive<T>()`） | 必须正好 `application/json` | 400 一句固定文案 | 400 | 400 |
 * | {@link receiveTextBody}（`receiveText()`+`readTree`） | **不看** | `{}` | `{}` | `请求必须是 JSON 对象` |
 * | `receiveObjectBody`（本条，`request.json()`） | **不看** | `JSON 格式非法` | 返回 `null`→调用方判 | `请求必须是 JSON 对象` |
 *
 * 第三套来自旧宿主 `jsonObjectBody()`（认证 / 资料 / runtime CRUD 三组端点用它），
 * 前身是 `Json.decodeFromString` + 手写 `instanceof` 判定，所以：
 *
 * - 空体与全空白走的是**解析失败**分支（`Unexpected end of JSON input`），
 *   文案是 `JSON 格式非法` —— 不是 `请求体缺失、格式错误或 Content-Type 不受支持`；
 * - `Content-Type` 完全不参与判定（`request.json()` 不看头）；
 * - 字面量 `null` 是**合法 JSON**，`request.json()` 返回 `null` 而不是抛错，
 *   于是这条通道把它交给调用方判（认证端点会把它当「不是对象」→ 400）。
 *
 * 「字面量 `null` 到底是 400 还是 `{}`」这三条通道给了三种答案，是**实测**的
 * JVM 行为差异，不是实现瑕疵。把它们合成一个函数会让至少一类端点的文案变掉，
 * 而前端按文案分支。
 */
export function receiveObjectBody(raw: string): Readonly<Record<string, unknown>> {
  let value: unknown
  try {
    value = raw.trim().length === 0 ? JSON.parse("") : JSON.parse(raw)
  } catch {
    throw platformValidationError("JSON 格式非法")
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw platformValidationError("请求必须是 JSON 对象")
  }
  return value as Readonly<Record<string, unknown>>
}

/** `PlatformWeb.kt` 的 `respondRequestBodyError()` 文案，逐字。 */
const LEGACY_BODY_SHAPE_ERROR = "请求体缺失、格式错误或 Content-Type 不受支持"

function bodyShapeError(): Error {
  return platformValidationError(LEGACY_BODY_SHAPE_ERROR)
}

/**
 * 造一个 `platformError("validation", …)` 形状的错误。
 *
 * 不 import `@zjarlin/platform-http/shared` 的工厂函数：那会让本文件与同一包的
 * `shared/` 之间出现一个只为一个函数存在的依赖；而 `isPlatformError` 判的是
 * **形状**（`kind` + `status`），构造出来与工厂产出等价，适配器无法区分也不需要区分。
 */
function platformValidationError(message: string): Error {
  return Object.assign(new Error(message), { kind: "validation", status: 400 })
}

/**
 * `Content-Type` 是不是 Ktor 认的 JSON：媒体类型必须**正好**是 `application/json`。
 *
 * 只容忍参数段（`; charset=...`）与大小写。缺省也拒 —— 脚本与探针很容易忘，
 * 两边在这件事上必须一致，否则会出现「本地通、线上 400」。
 */
function isJsonContentType(value: string | null): boolean {
  if (value === null) return false
  const mediaType = value.split(";")[0]?.trim().toLowerCase() ?? ""
  return mediaType === "application/json"
}

/**
 * 查询参数取值，语义对齐 `URLSearchParams.get()`。
 *
 * **实测的差异**：Elysia 把 query 解析成普通对象，重复键会变成**数组**
 * （`?a=1&a=2` → `{ a: ["1","2"] }`），而旧协议走
 * `new URL(request.url).searchParams.get("a")`，得到的是**第一个**值。
 * 直接 `query.a` 用会在重复键时把数组当字符串用（`String(["1","2"])` →
 * `"1,2"`），一条旧前端拼出来的请求就从「按第一个值过滤」变成「按拼接串过滤」，
 * 不报错、只是查不到数据。
 *
 * 空值语义也照旧：`?a` 与 `?a=` 都是空串（实测），不是 `undefined`；
 * 没传键才是 `undefined`。
 */
export function queryFirst(
  query: Readonly<Record<string, unknown>>,
  name: string,
): string | undefined {
  const value = query[name]
  if (value === undefined) return undefined
  if (typeof value === "string") return value
  if (Array.isArray(value)) {
    const first = value[0]
    return typeof first === "string" ? first : undefined
  }
  return undefined
}

/** `queryFirst` 的空串兜底版本：`?? ''` 是旧代码里最常见的用法。 */
export function queryText(query: Readonly<Record<string, unknown>>, name: string): string {
  return queryFirst(query, name) ?? ""
}

/**
 * 合并「实现推导出的路由」与「尚未实现的预留路由」。
 *
 * 冲突判定用**方法和路径都相同**：同一对 `(method, path)` 只能出现一次。
 * 实现了却又在 `reserved` 里列一遍是缺陷（说明有人改完没删预留项），
 * 当场抛而不是静默去重 —— 去重会让「预留项忘了删」永远不被发现。
 */
function mergeRoutes(
  implemented: readonly RouteSpec[],
  reserved: readonly RouteSpec[],
): readonly RouteSpec[] {
  const seen = new Set(implemented.map((route) => `${route.method} ${route.path}`))
  for (const route of reserved) {
    const key = `${route.method} ${route.path}`
    if (seen.has(key)) {
      throw new Error(
        `platform-http: 路由 ${key} 已实现，不能再列进 reserved（改完要删掉预留项）`,
      )
    }
    seen.add(key)
  }
  return [...implemented, ...reserved]
}

/**
 * 取已鉴权主体；没有就抛 401。
 *
 * 用在「路由层也要兜一次」的场景：适配器已经拦过，但功能包的用例会直接调
 * `RouteApp.handle`（不经过适配器），不能靠上游保证一定过了鉴权。
 * 文案与 `system-api` 的 `LEGACY_INVALID_TOKEN_MESSAGE` 一致
 * （`未登录或令牌已失效`），前端按这句判断「该跳登录了」。
 */
export function requirePrincipalOf(
  context: RouteCallContext,
): NonNullable<RouteCallContext["principal"]> {
  const principal = context.principal
  if (principal === undefined || principal === null) {
    throw Object.assign(new Error("未登录或令牌已失效"), {
      kind: "authentication",
      status: 401,
    })
  }
  return principal
}

/**
 * 把客户端的请求体**原字节**读出来。
 *
 * `GET` / `HEAD` 不读：它们的语义里没有体，读了只会把「无体」变成空字符串，
 * 于是这一对本该区分的形状被抹平（旧协议里 `POST` 无体与 `POST` 空体在部分
 * 端点上给不同结果）。
 *
 * 读失败（流被上游读过、连接中断）返回空字符串而不是抛：抛在这里会让一条
 * 「客户端没把体发完」的请求变成 500 服务器内部错误，而它在任何实现下都该是
 * 4xx。真正的判定交给处理器 —— 它拿到空串会走「请求体缺失」那一支。
 */
async function readRawBody(request: Request): Promise<string> {
  if (request.method === "GET" || request.method === "HEAD") return ""
  if (request.body === null) return ""
  try {
    return await request.text()
  } catch {
    return ""
  }
}

/**
 * 造一条转发给 Elysia 的请求。
 *
 * ## 为什么转发出去的请求**不带 body**
 *
 * Elysia 的请求体解析是**强制**的：`parse: []` / `parse: false` / 自定义
 * `onParse` 都拦不住它（三条都实测过，空数组等于「用默认解析器」，自定义
 * `onParse` 的返回值仍然会被再解析一遍）。只要请求上带了 `application/json`
 * 的字节，坏 JSON 就会在**进入处理器之前**抛 `JSON Parse error`。
 *
 * 后果不是「多一次解析」，而是**错误文案被换掉了**：旧协议里
 * `PUT /system/area/move` 带 `not-json` 在 JVM 上是
 * `请求体缺失、格式错误或 Content-Type 不受支持`（`receive<T>()` 通道），
 * 而 Elysia 会先给出 `JSON 格式非法`（`receiveText()` 通道的文案）——
 * 两条路径的文案被一个基础设施细节串了线，前端按文案分支的地方就会误判。
 *
 * 所以这里的选择是：**一个字节都不给它**。原字节只挂在
 * {@link RAW_BODY} 符号上，处理器用 {@link receiveJsonBody} /
 * {@link receiveTextBody} 自己按所属路径的判据解析。
 *
 * 代价是 Elysia 的 `({ body })` 恒为 `undefined`。这是**故意的**：
 * 让它能取到值，就等于允许处理器绕过那两条判据、直接消费一个「被 Elysia
 * 按它自己的规则解析过」的值，而那个规则既不是 `receive<T>()` 也不是
 * `receiveText()`。
 *
 * ## 其余两件必须做对的事
 *
 * 1. **URL 只用 `routeKey` 相对路径**，origin 固定成 `http://localhost`
 *    （Elysia 内部 `url.indexOf("/", 11)` 的短 origin 陷阱，见 {@link urlOf}）。
 * 2. **请求头原样保留**（含 `Content-Type`）。处理器要按它复刻
 *    「`receive<T>()` 只认 `application/json`」那条判据，头丢了就判不了。
 *    `content-length` 删掉：它与实际 body 已经不符（body 是空的），留着
 *    会让 Bun 按头等一个永远不来的字节数。
 */
function forwardedRequest(
  url: string,
  source: Request,
  raw: string,
  context: RouteCallContext,
): Request {
  const headers = new Headers(source.headers)
  headers.delete("content-length")
  const forwarded = new Request(url, { method: source.method, headers })
  // 请求对象不被 Elysia 复制（实测 `ctx.request === 传入的那个`），所以挂在这里
  // 的符号处理器就能读到 —— 这是把「已鉴权上下文」与「原字节」带进 Elysia 的
  // 唯一通道：`app.handle(request, extra)` 的第二个参数不会出现在处理器里
  // （实测 `(ctx) => Object.keys(ctx)` 里没有它）。
  const carrier = forwarded as unknown as Record<symbol, unknown>
  carrier[ROUTE_CONTEXT] = context
  carrier[RAW_BODY] = raw
  return forwarded
}


/**
 * Kotlin `Controller` 契约在 TypeScript 侧的对应物。
 *
 * Kotlin 那边的形状是：
 *
 * ```kotlin
 * interface Controller {
 *     val routeKey: String
 *     fun Route.install(route: Route)
 * }
 * ```
 *
 * 每个 `Controller` 用 Koin `@Single` 注册，宿主启动时把整批实现装进路由树。
 * 这里做同样的事，只换两个平台名词：
 *
 * | Kotlin | 这里 |
 * | --- | --- |
 * | `@Single` (Koin) | `@Single(ApiController)`（`@zjarlin/cordis-ext/backend`） |
 * | `Controller.routeKey` | {@link ApiController.routeKey} |
 * | `fun Route.install(route: Route)` | {@link ApiController.routeApp} |
 * | 宿主遍历 `getAll<Controller>()` | `root.di.getAll(ApiController)` |
 *
 * ## 为什么是抽象类而不是 `interface`
 *
 * `@Single(Token)` 的 token 必须有**运行时值**：`interface` 在编译后被完全擦除，
 * `@Single(RouteApp)` 会直接抛 `ReferenceError: RouteApp is not defined`（实测）。
 * 抽象类既是类型又是值，还允许 `getAll()` 拿到「全部 Controller」这个目录。
 *
 * ## 为什么 Controller 自己持有 `routeApp` 而不是提供 `install()`
 *
 * Elysia 的 `defineRouteApp` 已经把「路由表从实现反查」这件事做掉了（`app.routes`），
 * 再让 Controller 去碰 `new Elysia()` 就会把 Elysia 泄漏进每个功能包。
 * Controller 只声明「我的路由长这样」，装配、信封、404/405 判定留在适配器里 ——
 * 这与 Kotlin 侧 `Controller.install(route)` 里只写 `route { get { … } }` 是同一条边界。
 *
 * ## 实现要点（实测踩过的三条）
 *
 * 1. **构造函数必须逐个 `@inject(Token)`**：功能包的 tsconfig 不开
 *    `emitDecoratorMetadata`（Bun 按进程级 tsconfig 决定，包级设置无效），
 *    省略 `@inject` 的隐式注入会报
 *    `Found unexpected missing metadata on type "X"`。
 * 2. **字段初始化器里不要立即读注入字段**：`super()` → 字段初始化 → 参数属性赋值，
 *    所以 `readonly x = this.service.foo()` 拿到的是 `undefined`。写在方法体或
 *    `defineRouteApp` 的 handler 闭包里（请求期求值）才是对的。
 * 3. **一个契约一个 token，不复用页面的 `XxxService`**：前端 HTTP 适配器也用
 *    `@Single(XxxService)`，后端实现再绑同一个 token 会让 `get()` 报
 *    `Ambiguous bindings`，而 `getAll()` 只是静默回两个（失败点离得很远）。
 *    后端侧契约单独声明（`XxxQueryService` 之类），页面契约只给前端适配器。
 */
export abstract class ApiController {
  /**
   * 接口基址，与 Kotlin `Controller.routeKey` 逐字一致（`/system/post`）。
   *
   * 适配器按它做最长前缀匹配，所以嵌套路由（`/system/menu` 与
   * `/system/menu/metadata`）不会互相吃掉。
   */
  abstract readonly routeKey: string

  /**
   * 本 Controller 的完整路由。
   *
   * 用 `defineRouteApp(this.routeKey, …)` 构造；端点表由 `app.routes` 反查，
   * 不需要另写一份声明。
   */
  abstract readonly routeApp: RouteApp<RouteCallContext>

  /**
   * 未实现但必须在路由表里的端点（Excel 导入导出这类）。
   *
   * 缺省为空：已实现的端点一律由 `routeApp` 反查，两边不会漂移。
   */
  readonly reserved: readonly RouteSpec[] = []
}

/**
 * 从一批 Controller 取路由模块。
 *
 * 宿主侧唯一该写的一行：
 *
 * ```ts
 * const modules = controllers.map((controller) => controller.routeApp)
 * ```
 *
 * 之所以提供这个函数而不是让每个宿主自己 `map`：`RouteApp` 与 `LegacyRouteSource`
 * 的形状差异（后者多一个可选 `anonymous`）值得只在一处消化。
 */
export function routeAppsOf(controllers: Iterable<ApiController>): readonly RouteApp[] {
  return [...controllers].map((controller) => controller.routeApp)
}
