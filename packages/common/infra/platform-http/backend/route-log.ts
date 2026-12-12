/**
 * 路由层的**访问日志**：正常请求两条（请求 / 结果），失败请求两条（请求 / 失败）。
 *
 * ```
 * [Request]  [GET] /admin-api/system/dept/list
 * [Response] [GET] /admin-api/system/dept/list
 * ```
 *
 * 装在 {@link createRoutePlugin} 里，所以「一个功能包写路由就自动有日志」是结构性事实，
 * 不需要每个 Controller 记得包一层。
 *
 * ## 为什么不用 `mapResponse`（截图那种写法在这里不生效）
 *
 * 截图用的是 `.mapResponse('global', …)`。本仓的 `createRoutePlugin` 固定 `aot: false`
 * （见 `route-app.ts` 的 `ELYSIA_OPTIONS` 注释）。实测（bun 1.4.2 / elysia 1.4.32）：
 *
 * | 钩子 | `aot: false` 下的行为 |
 * | --- | --- |
 * | `mapResponse` | **一次都不触发**（`handle` 走 `createDynamicHandler`，它不调 `event.mapResponse`） |
 * | `onAfterHandle` | 触发，同步，`ctx.response` 就是处理器的原返回值 |
 * | `onAfterResponse` | 触发，但被 `setImmediate` 推迟到响应写出之后 |
 * | `onError` | 触发，且**第一个返回非空值的处理器赢** |
 *
 * 所以「渲染阶段」换成 `onAfterHandle`：同样是「处理器跑完、还没序列化」的时刻，
 * 但它真的会跑。
 *
 * ## 三条路径的分工
 *
 * | 路径 | 谁记 |
 * | --- | --- |
 * | 正常返回 | `onAfterHandle`（同步，`ctx.response` 即截图里的 `responseValue`） |
 * | 处理器抛错 / 校验失败 / 请求体坏 | `onError` |
 * | 路由没命中（本模块不认这条路径） | **不记**，交回适配器由真正处理它的模块记 |
 *
 * 最后一条不是遗漏：同一 `routeKey` 下可能挂着多个 `Elysia 插件`（`/iot/device` 同时有
 * 资产目录与装配工作台），适配器逐个试、谁返回 `NOT_HANDLED` 就试下一个。若在这里记
 * 「没命中」，一条请求会产出两三条日志而只有一条是真的。实测路径不匹配时 Elysia 在
 * 进入 `beforeHandle` **之前**就 404 了，所以本模块天然不会记到别人头上。
 *
 * ## `onError` 必须排在平台自己的 `onError` **前面**
 *
 * Elysia 的错误链是「第一个返回非空值的处理器赢」，而平台在 `route-app.ts` 注册的
 * `onError` 一定会 `return` 错误信封。排在它后面 = 永远不执行，且没有任何报错。
 * 所以 `route-app.ts` 的链式顺序固定为：
 * `derive → 本文件的三个钩子 → 平台 onError → 平台 onAfterHandle`。
 *
 * 同理，`onAfterHandle` 要排在平台那条（把 `rawRouteResponse` 换成真 `Response`）
 * **之前**，否则日志里看到的是「已经换了形状的」值，而不是处理器真正返回的东西。
 *
 * ## 记录什么、不记录什么
 *
 * - **记**：方法、路径、路由模板、路由模块键、状态码、耗时、登录用户与租户、
 *   查询参数、路径参数、请求体（脱敏后）、白名单请求头、客户端地址。
 * - **不记**：任何响应正文。响应可能是 SSE 流（`upload-progress/stream`），读它会把
 *   流吃掉、让客户端永远收不到事件；对 JSON 响应再 `JSON.stringify` 一遍则让日志量随
 *   业务数据量线性增长，采集端按行切分时整批丢弃。截图里
 *   `redact(await responseBody(value))` 那一句在有流式端点的宿主上不能照抄。
 *
 * 脱敏判据全部在 `log-redaction.ts` 里，本文件只负责「取哪些字段」。
 */

import { ElysiaCustomStatusResponse, NotFoundError, StatusMap, type AnyElysia } from "elysia"

import { clientIpOf, originalMethodOf } from "./request-facts.ts"
import { loggedHeaders, redact, summarizeBody } from "./log-redaction.ts"

/** 一条日志属于哪一段。 */
export type RequestLogPhase = "request" | "response" | "error"

/**
 * 一条访问日志。
 *
 * `message` 是给人看的一行（与既有启动日志同格式），`fields` 是给机器筛的结构化字段。
 * 桥接层（宿主的 `RuntimeLogger`）把两者一起写出，所以「按 `routeKey` 过滤」与
 * 「人眼扫一遍」都能做到。
 */
export interface RequestLogEntry {
  readonly phase: RequestLogPhase
  readonly message: string
  readonly fields: Record<string, unknown>
}

/**
 * 日志出口。
 *
 * `enabled` 必须是**同步可读的布尔**：禁用时每个请求每段只多一次属性读，不做
 * `redact` / `JSON.parse` / 字符串拼接。把「要不要打」推迟到出口内部判断，会让
 * 禁用的代价变成「照常序列化一遍再丢掉」—— 那正是这条日志最容易变成瓶颈的地方。
 */
export interface RequestLogSink {
  readonly enabled: boolean
  log(entry: RequestLogEntry): void
}

/** 什么都不做的出口：进程级缺省值（宿主没装日志时就是它）。 */
const DISABLED_SINK: RequestLogSink = {
  enabled: false,
  log: () => {},
}

/**
 * 进程级出口。
 *
 * 为什么是进程级而不是 `createRoutePlugin` 的入参：`Elysia 插件` 在**容器注入**那一刻就
 * 建好了（`@Single(ApiController)` 的 eager 单例），而宿主的配置（`LOG_LEVEL`）
 * 要到插件阶段才解析完 —— 那时所有 Elysia 插件 早已注册完毕。按「注册时传快照」实现，
 * 症状是**日志永远不打**且没有任何报错。
 *
 * 与 `installRouteAuthAspect()` 同一条取舍：进程级表 + 调用期读取。
 */
let currentSink: RequestLogSink = DISABLED_SINK

/** 装一个出口；返回的句柄恢复成装之前的那一个（用例与热重载都要能摘掉）。 */
export function installRequestLog(sink: RequestLogSink): () => void {
  const previous = currentSink
  currentSink = sink
  let released = false
  return () => {
    if (released) return
    released = true
    // 只有「还是我装的那个」才回滚：期间别人又装了一个，就不该被我撤掉。
    if (currentSink === sink) currentSink = previous
  }
}

/** 当前出口（诊断与用例用）。 */
export function requestLogSink(): RequestLogSink {
  return currentSink
}

/** 恢复成「不记录」；只在用例里用。 */
export function resetRequestLog(): void {
  currentSink = DISABLED_SINK
}

/** 这条路由的静态事实，注册期就知道，放进闭包比每次请求反推更省也更准。 */
export interface RouteLogOptions {
  /** 路由模块键（`/system/dept`），来自 `createRoutePlugin`。 */
  readonly routeKey: string
}

/**
 * 把访问日志的三个钩子装到 `createRoutePlugin` 建的那个实例上。
 *
 * 调用点**必须在**平台的 `onError` / `onAfterHandle` 之前（理由见文件头）。
 * 三个钩子都是**本实例作用域**（Elysia 的默认 local），不是 `as: 'global'`。
 *
 * 官方组合把几十个功能包插件 `.use()` 到同一个 App 上之后，`as:'global'` 的钩子
 * 会跨插件生效：每个包都装一份同名 `logRequestHook`，Elysia 按钩子名去重，
 * 最后只剩**一个包**的 `options.routeKey` —— 实测 `/system/auth/login` 的日志
 * 被打成 `routeKey: '/iot/driver'`，而路由本身完全正确。local 钩子只覆盖本实例
 * 注册的路由，`routeKey` 与命中的插件一致；功能包都是在本实例上直接写
 * `.get()/.post()`，没有再 `use()` 子应用。
 */
export function installRouteLog(instance: AnyElysia, options: RouteLogOptions): void {
  /** 请求开始时刻。用 `WeakMap` 而不是往 `ctx` 上加字段：`ctx` 是 Elysia 的，不该被污染。 */
  const startedAt = new WeakMap<Request, number>()
  instance
    .onBeforeHandle(function logRequestHook(ctx) {
      if (!currentSink.enabled) return
      const view = ctx as unknown as LogContext
      startedAt.set(view.request, performance.now())
      currentSink.log(requestEntryOf(view, options))
    })
    .onAfterHandle(function logResponseHook(ctx) {
      if (!currentSink.enabled) return
      const view = ctx as unknown as LogContext
      currentSink.log(responseEntryOf(view, options, startedAt.get(view.request)))
    })
    .onError(function logErrorHook(ctx) {
      if (!currentSink.enabled) return
      const view = ctx as unknown as LogContext
      // 「本模块不认这条路径」不是一次失败，而是「请交给下一个模块」。
      // 记下来会让同一条请求产出两三条日志，而只有之一是真的（见文件头的三条路径表）。
      // 判 `NotFoundError` 而不是 `code === 'NOT_FOUND'`：后者是 Elysia 给未分类异常
      // 用的同一套字符串，处理器自己抛的业务 404 也可能撞上。
      if (view.error instanceof NotFoundError) return
      currentSink.log(errorEntryOf(view, options, startedAt.get(view.request)))
    })
}

/** 钩子拿到的上下文里本文件会读的那几格（其余不碰）。 */
interface LogContext {
  readonly request: Request
  readonly set: { status?: number | keyof typeof StatusMap }
  readonly body?: unknown
  readonly query?: unknown
  readonly params?: unknown
  readonly rawBody?: unknown
  readonly response?: unknown
  readonly code?: unknown
  readonly error?: unknown
  readonly context?: unknown
  readonly route?: unknown
}

function methodOf(request: Request): string {
  // `HEAD` 被适配器重派成 `GET`（Ktor `AutoHeadResponse` 的形状），所以要看符号位：
  // 日志里说 `GET` 会让「客户端到底用什么方法」永远查不出来。
  // 符号缺失时 `originalMethodOf` 已经回落到 `request.method`（见 `request-facts.ts`），
  // 所以这里不该再有第二层兜底 —— 那只会让人以为「存在两种取不到的情况」。
  return originalMethodOf(request).toUpperCase()
}

function pathOf(request: Request): string {
  try {
    return new URL(request.url).pathname
  } catch {
    // 理论上总能解析；解析不出来时宁可给空串，也不让日志把请求打挂。
    return ""
  }
}

/**
 * 登录主体：只取用户编号与租户号。
 *
 * 不记 `accessToken`（它是凭据）。匿名路由上 `principal` 为空，此时退回
 * `context.visitTenantId`（适配器给的匿名上下文里带访问租户）。
 *
 * 租户号按十进制字符串收录：19 位租户号经过 `number` 会舍入，日志若写成
 * 另一个数，跨租户排障会直接查错对象。
 */
function principalFieldsOf(context: unknown): Record<string, unknown> {
  if (context === null || typeof context !== "object") return {}
  const principal = (context as { principal?: unknown }).principal
  const tenantId = (context as { visitTenantId?: unknown }).visitTenantId
  if (principal === null || typeof principal !== "object") {
    return typeof tenantId === "string" ? { tenantId } : {}
  }
  const record = principal as { userId?: unknown; tenantId?: unknown }
  return {
    ...(typeof record.userId === "number" ? { userId: record.userId } : {}),
    ...(typeof record.tenantId === "string" ? { tenantId: record.tenantId } : {}),
  }
}

/** 解析后的状态码。三种来源的优先级见 `route-app.ts` 的 `responseStatusOf` 注释。 */
function statusOf(ctx: LogContext, value: unknown): number {
  // ① 处理器直接给的 `Response`：状态码是它自己的事实。
  if (value instanceof Response) return value.status
  // ② `status(404, …)` 的产物：`code` 是数字。
  if (value instanceof ElysiaCustomStatusResponse) return Number(value.code)
  // ③ `set.status`：可能是数字，也可能是 Elysia 的状态名。
  const declared = ctx.set.status
  if (typeof declared === "string") {
    const mapped = StatusMap[declared]
    if (typeof mapped === "number") return mapped
  }
  if (typeof declared === "number") return declared
  return 200
}

/** 耗时（毫秒）。`startedAt` 缺省说明这条请求没进过 `beforeHandle`，不写这一格。 */
function durationOf(startedAt: number | undefined): number | undefined {
  if (startedAt === undefined) return undefined
  // 四舍五入到毫秒：`performance.now()` 的亚毫秒精度在日志里没有意义。
  return Math.round(performance.now() - startedAt)
}

function requestEntryOf(ctx: LogContext, options: RouteLogOptions): RequestLogEntry {
  const method = methodOf(ctx.request)
  const path = pathOf(ctx.request)
  const contentType = ctx.request.headers.get("content-type")
  return {
    phase: "request",
    message: `[Request] [${method}] ${path}`,
    fields: {
      routeKey: options.routeKey,
      method,
      path,
      ...(typeof ctx.route === "string" ? { route: ctx.route } : {}),
      ...principalFieldsOf(ctx.context),
      ...(clientIpOf(ctx.request) === null ? {} : { clientIp: clientIpOf(ctx.request) }),
      query: redact(ctx.query ?? {}),
      params: redact(ctx.params ?? {}),
      // 请求体的原文在 `rawBody` 符号上（`ctx.body` 在 `aot: false` 下是 `undefined`，
      // 实测：适配器把字节挂在符号上、Elysia 不再解析它）。见 `route-app.ts` 的 `derive`。
      ...bodyFieldOf(ctx, contentType),
      headers: loggedHeaders(ctx.request.headers),
    },
  }
}

function bodyFieldOf(ctx: LogContext, contentType: string | null): Record<string, unknown> {
  const raw = typeof ctx.rawBody === "string" ? ctx.rawBody : undefined
  const summarized = summarizeBody(raw, contentType)
  // 没有正文时不写这个键：`body: undefined` 会让「GET 请求」与「带了空 body 的 POST」
  // 在结构化日志里同形，而后者在旧协议里是有语义的（`receiveText()` 把空体当「不带条件」）。
  return summarized === undefined ? {} : { body: summarized }
}

function responseEntryOf(
  ctx: LogContext,
  options: RouteLogOptions,
  startedAt: number | undefined,
): RequestLogEntry {
  const method = methodOf(ctx.request)
  const path = pathOf(ctx.request)
  const status = statusOf(ctx, ctx.response)
  const duration = durationOf(startedAt)
  return {
    phase: "response",
    message: `[Response] [${method}] ${path}`,
    fields: {
      routeKey: options.routeKey,
      method,
      path,
      status,
      ...(duration === undefined ? {} : { durationMs: duration }),
      ...principalFieldsOf(ctx.context),
      // 只记「回的是什么形状」，不记内容。`rawResponse` 端点（文件字节）额外标出来：
      // 它们的状态码不是 200 而是 206/204，日志里能一眼分清「下载成功」与「普通查询」。
      responseKind: valueKindOf(ctx.response),
    },
  }
}

function errorEntryOf(
  ctx: LogContext,
  options: RouteLogOptions,
  startedAt: number | undefined,
): RequestLogEntry {
  const method = methodOf(ctx.request)
  const path = pathOf(ctx.request)
  const error = ctx.error
  const kind = typeof (error as { kind?: unknown })?.kind === "string"
    ? (error as { kind: string }).kind
    : typeof ctx.code === "string" ? ctx.code : undefined
  const status = typeof (error as { status?: unknown })?.status === "number"
    ? (error as { status: number }).status
    : typeof ctx.code === "number" ? ctx.code : 500
  const duration = durationOf(startedAt)
  return {
    phase: "error",
    message: `[Response] [${method}] ${path} 失败`,
    fields: {
      routeKey: options.routeKey,
      method,
      path,
      status,
      ...(kind === undefined ? {} : { errorKind: kind }),
      errorName: error instanceof Error ? error.name : typeof error,
      // 错误文案本身要留在日志里：它正是「用户看到了什么」与「服务端为什么失败」之间
      // 唯一的连接点。它不含凭据（平台错误文案是常量，业务错误文案由服务层给出）。
      errorMessage: error instanceof Error ? error.message : String(error),
      ...(duration === undefined ? {} : { durationMs: duration }),
      ...principalFieldsOf(ctx.context),
    },
  }
}

/**
 * 处理器返回值的**形状**（不是内容）。
 *
 * 取值刻意很少：它是给人扫日志用的分类，不是给机器做穷举的枚举 ——
 * 每多一种就要多写一条用例去钉，而读者并不关心 `Map` 与 `Set` 的差别。
 */
function valueKindOf(value: unknown): string {
  if (value === null) return "null"
  if (value === undefined) return "empty"
  if (value instanceof Response) return "response"
  if (value instanceof ElysiaCustomStatusResponse) return "status"
  if (Array.isArray(value)) return "array"
  if (value instanceof Uint8Array) return "bytes"
  if (typeof value === "string") return "text"
  if (typeof value === "object") return "object"
  return typeof value
}

/**
 * 适配器层的「**根本没进路由**」日志：鉴权失败、404、405、坏租户头。
 *
 * ## 为什么这一层必须自己记
 *
 * 上面三条钩子挂在 Elysia 实例上，而下面这些请求在**进 Elysia 之前**就被
 * `官方 Elysia App` 拒了：
 *
 * | 情况 | 谁拒的 | 进 Elysia 了吗 |
 * | --- | --- | --- |
 * | 缺令牌 / 令牌失效 | `contexts.authenticated()` | 没有 |
 * | 路径没注册 | `matchRoute()` 抛 `RouteNotRegistered` | 没有 |
 * | 方法不对 | `matchRoute()` 抛 `MethodNotAllowed` | 没有 |
 * | `tenant-id` 不是整数 | `contexts.validate()` | 没有 |
 *
 * 只装路由钩子的话，这几类请求在日志里**完全不存在** —— 而它们恰恰是最常被问起
 * 的那几类（「为什么 401」「这个地址是不是没迁」「扫端点在刷什么」）。少这一层，
 * 日志只能回答「进来的请求里发生了什么」，回答不了「为什么有请求没进来」。
 *
 * ## 为什么只有一条出口、而不是让适配器自己拼字符串
 *
 * 字段名、脱敏判据、`message` 的形状必须与路由层**逐字一致**，否则同一个部署里
 * 两套日志格式，采集端的查询要么写两份、要么按「猜」去 union。所以这里只做
 * 「适配器知道而路由层不知道的那几格」（`layer` / `status` / `errorKind`）。
 *
 * ## 不读请求体
 *
 * 拒绝发生在「还没解析请求体」的时刻：读它会把流吃掉，而这条请求不会再被转发，
 * 于是日志里多一份正文、调用方少一份可诊断性（拿不到字节的人无法复现）。
 * 需要正文时，那是「进了路由之后」的事 —— 那边 `derive` 的 `rawBody` 已经缓存过。
 */
export interface RejectedRequestLog {
  readonly request: Request
  /**
   * 归一化之后的路径（**已剥掉 `API_PREFIX`**），与路由层记的 `path` 必须同形。
   *
   * 为什么不能直接用 `request.url` 的 pathname：适配器是在前缀**之后**工作的 ——
   * 同一条 `GET /admin-api/system/dept/list`，进了路由的那次记的是
   * `/system/dept/list`（它的 `prefix` 是 `/system/dept`）。若这里记完整 URL，
   * 「按 path 分组数请求」会得到两批互不相交的键，而**这种分裂不会报错**，
   * 只是让「这个端点被调了多少次」永远少一半。
   */
  readonly path?: string
  /** 最终对外写出的 **HTTP** 状态码（405 空体 / 404 信封 / 200+信封码）。 */
  readonly status: number
  /**
   * 信封里的业务码（旧协议把 401/400/500 放在这里，HTTP 恒 200）。
   *
   * 为什么不能只记 `status`：本仓绝大多数拒绝是 `http=200 + code=401`，只记 `status`
   * 的话日志里全是 200，而排障时问的正是「为什么 401」。两者都给，
   * 「HTTP 层怎么了」与「应用层怎么了」才分得开 —— 这两个数字不一致**本身就是**
   * 旧协议的特征，混成一个字段会让那个特征消失。
   */
  readonly code?: number
  /** 分类（`authentication` / `routeMiss` / `methodNotAllowed` / `validation` / …）。 */
  readonly kind: string
  /** 人可读的原因；只在**本来就是常量文案**的来源给（见调用方注释）。 */
  readonly reason?: string
  /** 已经解析出的上下文（鉴权之后才失败时有值）。 */
  readonly context?: unknown
  /** 监听器给的套接字对端（`undefined` = 这个宿主拿不到）。 */
  readonly clientIp?: string | null
  /** 从进入 `handleRequest` 到失败判定的毫秒数。 */
  readonly durationMs?: number
}

/**
 * 记一条「没进路由」的请求：**两条**，与路由层同形（请求 / 失败）。
 *
 * 两条而不是一条：日志消费者按 `phase: "request"` 数流量，只在失败路径上少一条
 * 请求行，会让「总请求数」与「按路径分组的请求数」对不上，而那种偏差没有任何报错。
 */
export function logRejectedRequest(rejection: RejectedRequestLog): void {
  // 先取一次快照：`enabled` 与 `log` 必须来自同一个出口，否则
  // 「刚被 release 掉、下一个又装上了」的间隙里会读到一半新一半旧。
  const sink = currentSink
  if (!sink.enabled) return
  const { request } = rejection
  const method = methodOf(request)
  const requestPath = pathOf(request)
  const path = rejection.path ?? requestPath
  const clientIp = rejection.clientIp ?? clientIpOf(request)
  const common = {
    /**
     * 这一格是给读者的**第一个**问题准备答案的：「为什么这条没有 `routeKey`」。
     * 有 `routeKey` = 进了某个功能包的路由；`adapter` = 连路由都没进。
     * 缺了它，前者与后者在日志里只差一个字段的存在与否，看不出是两种性质。
     */
    layer: "adapter",
    method,
    path,
    // 只在与 `path` 不同时写：绝大多数部署没有前缀（或剥完两者相同），
    // 时多一格恒等于 `path` 的字段只会让「按字段数查什么」多一次无意义的比较。
    ...(path === requestPath ? {} : { requestPath }),
    ...(clientIp === null || clientIp === undefined ? {} : { clientIp }),
    ...principalFieldsOf(rejection.context),
  }
  sink.log({
    phase: "request",
    message: `[Request] [${method}] ${path}`,
    fields: {
      ...common,
      query: redact(queryOf(request)),
      headers: loggedHeaders(request.headers),
    },
  })
  sink.log({
    phase: "error",
    message: `[Response] [${method}] ${path} 失败`,
    fields: {
      ...common,
      status: rejection.status,
      ...(rejection.code === undefined ? {} : { code: rejection.code }),
      errorKind: rejection.kind,
      ...(rejection.reason === undefined ? {} : { errorMessage: rejection.reason }),
      ...(rejection.durationMs === undefined ? {} : { durationMs: rejection.durationMs }),
    },
  })
}

/** 查询参数；URL 解析不出来时给空对象（与 {@link pathOf} 同一条兜底取向）。 */
function queryOf(request: Request): URLSearchParams {
  try {
    return new URL(request.url).searchParams
  } catch {
    return new URLSearchParams()
  }
}
