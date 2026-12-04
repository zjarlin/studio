/**
 * 浏览器可安全 import 的那一半：平台错误种类与状态码、
 * 以及对 Kotlin `platform-core` 里 `CallContext` / `LoginPrincipal` 的字段级对齐。
 *
 * ## 命名心智模型（`HttpContext` 不是 Cordis 的 `Context`）
 *
 * - `HttpContext` = **一次 HTTP 调用**的身份载体：谁在调（`principal`）、以哪个租户调
 *   （`visitTenantId`）、带了哪个令牌（`accessToken`）。一次请求一个，用完即弃。
 * - 登录态 = `HttpContext.principal`（`LoginPrincipal`）。需要「注入登录态」的一侧注入的是
 *   **能取到当前 `HttpContext` 的 provider**（Kotlin 侧即 `CallContextProvider`），
 *   而不是把某一次调用的 `HttpContext` 存成服务字段。
 * - Cordis `Context` 是**进程级**插件容器（服务表、fiber、disposer、isolate 作用域），
 *   全进程一个根。两者数量、生命周期、可变性都不同：把登录态挂到 Cordis `Context`
 *   或挂在 `@Single` 服务字段上，并发请求会互相覆盖租户，而租户正是 `where` 条件的来源。
 *
 * 类型名与 Kotlin 不同名（Kotlin 侧仍叫 `CallContext`，迁移期不改 Kotlin 库源码），
 * 但字段名、默认值、错误文案逐字一致 —— 改一边必须改另一边。
 *
 * 这里刻意**不导出任何 `@deepseek-ai/cordis` 或 Node 专有类型**：`frontend/` 的页面
 * 要判错误码，它不需要把服务端运行时拉进浏览器产物。
 *
 * 也**禁止**写 `export *`：服务端入口的插件元数据被同名导出顶掉会让插件永远 PENDING。
 */

/**
 * Kotlin `PlatformException.code` 的取值（`platform-core/PlatformExceptions.kt`）。
 *
 * 这些是**HTTP 状态码语义**，`platformError` 把它直接写在 `status` 上，不是自造的枚举。
 */
/**
 * 两个租户请求头名。**线协议的一部分，只有这一处定义。**
 *
 * 为什么单独导出、而不是各处写字面量：这两个字符串是**出站与入站唯一共享的契约**。
 * 出站（`ui-kit/config/axios`、`@zjarlin/http` 的策略层）负责 `headers.set(...)`，
 * 入站（`system-auth` 的 `parseTenantHeaders`、宿主的进程内传输）负责 `headers.get(...)`。
 * 两边各写一遍字面量时，改一处忘另一处的症状是**所有人静默落到默认租户** ——
 * 请求照常 200，只是查到了别的租户的数据；而两侧的测试里也各写一份字面量，
 * 于是还能互相通过。头名必须能从同一个符号取。
 *
 * 值不能改：旧协议（Kotlin）与已发布的前端产物都按这两个字符串收发，改名是一次协议变更。
 */
export const TENANT_HEADER = "tenant-id"

/** 本次调用实际访问的租户头（跨租户代访问时才与 {@link TENANT_HEADER} 不同）。 */
export const VISIT_TENANT_HEADER = "visit-tenant-id"

export const PLATFORM_ERROR_STATUS = {
  validation: 400,
  authentication: 401,
  authorization: 403,
  notFound: 404,
  conflict: 409,
} as const

export type PlatformErrorKind = keyof typeof PLATFORM_ERROR_STATUS

/**
 * 成功信封的业务码。**旧协议全仓唯一的值是 `0`**（`legacy-app` 的 `successEnvelope`、
 * JVM 的 `CommonResult.success`、进程内传输与浏览器策略层都认它）。
 *
 * 为什么值得一个常量：这个仓库曾经同时存在三种写法 —— `code === 0`、
 * `[0, '0'].includes(code)`、以及一处从另一个后端抄来的 `code === 200`。
 * 最后那种的失效方式最坏：**所有成功响应都被判成业务错误**，弹一条
 * 「系统未知错误」，而请求本身 200、数据也在 body 里。它一直没爆，只是因为那段
 * 实现当时没有调用方。
 *
 * `'0'` 也算成功：旧 JVM 网关在某些响应路径上把 `code` 序列化成字符串，
 * 已发布的前端产物按宽松相等比对，收到哪种都得当成功。
 */
export const PLATFORM_SUCCESS_CODE = 0

/** 判一个信封 `code` 是否表示成功；数字 `0` 与字符串 `'0'` 都算。 */
export function isSuccessCode(code: unknown): boolean {
  return code === PLATFORM_SUCCESS_CODE || code === String(PLATFORM_SUCCESS_CODE)
}

/**
 * Kotlin 的默认文案，逐字保留。
 *
 * 为什么不让调用方各自写：这些文案会出现在提示条与日志里，被运维与用户当作
 * 「是哪一类错」的判据。逐字保留是为了**跨实现可对照**（JVM 与 TS 对同一次失败
 * 说同一句话），不是为了给前端做分支 —— 前端的 401 分支判的是
 * `status === 401 || Number(code) === 401`，不判文案。
 */
export const PLATFORM_ERROR_MESSAGES = {
  authentication: "未登录",
  authorization: "没有该操作权限",
  notFound: "请求资源不存在",
  /** 唯一/外键/非空约束；与 Kotlin `runtime-crud` 的 `数据约束冲突` 同义。 */
  conflict: "数据约束冲突",
} as const

/**
 * 登录主体。字段名与类型逐字对齐 Kotlin `LoginPrincipal`。
 *
 * `userId` 用 `number` 而不是 bigint：JS 的安全整数上限是 2^53-1，
 * 平台的自增主键远小于它；用 bigint 会让 JSON 序列化与 Eden 类型都变复杂。
 */
export interface LoginPrincipal {
  readonly userId: number
  readonly userType: number
  readonly tenantId?: number | null
  readonly permissions: readonly string[]
  readonly roles: readonly string[]
}

/**
 * 一次 HTTP 调用的身份载体，字段逐字对齐 Kotlin `CallContext`。
 *
 * `principal` 是登录主体，`visitTenantId` 是本次调用实际访问的租户 —— 这两个字段合起来
 * 就是「登录态」。`visitTenantId` 默认等于 `principal.tenantId`，只有获得授权的跨租户
 * 代访问才不同。`accessToken` 仅服务端内部使用（透传给同应用的内部请求），
 * 不写进响应与日志。
 *
 * 这里是**普通对象**而不是 class：`platform-http` 要在测试里用字面量直接构造
 * （夹具不需要 `new` 一个上下文），还要被 `RouteHttpContext` 这种结构子集原样接收。
 * 带方法的实例在三件事上都要额外保证「方法别漏进日志或响应」，收益是零。
 */
export interface HttpContext {
  /**
   * 三个字段都显式带 `| undefined`。
   *
   * 「未登录」有两个自然来源：字段缺失（`{}`）与字段值为 `undefined`
   * （`{ principal: maybePrincipal }`）。后者在调用点最常见 —— 宿主从
   * `verifyAccess()` 的 `LoginPrincipal | undefined` 直接往这里传。
   * 只写 `?` 在开了 `exactOptionalPropertyTypes` 的宿主里会把这种传法判成
   * TS2379，而本包自身没开这个选项，于是症状只在消费方复现。`??` 判空本来
   * 就把两者当同一件事（见 `visitTenantIdOf` / `userIdOf`），类型上没必要更严。
   */
  readonly principal?: LoginPrincipal | null | undefined
  readonly visitTenantId?: number | null | undefined
  readonly accessToken?: string | null | undefined
}

/** 取本次调用实际访问的租户；两者都没有时返回 `null`（而不是 `undefined`，便于 `=== null` 判断）。 */
export function visitTenantIdOf(context: HttpContext): number | null {
  return context.visitTenantId ?? context.principal?.tenantId ?? null
}

/** 本次调用的用户 id；未登录得到 `null`。 */
export function userIdOf(context: HttpContext): number | null {
  return context.principal?.userId ?? null
}

/**
 * 语义错误的形状：带 `kind` 与 `status`。
 *
 * 状态码由 `platformError` 直接写在 `status` 上，路由层（`route-app.ts`）与
 * 旧协议适配器读它给出 HTTP 语义，不需要在中途再翻一次错误码。
 * 语义错误带 `kind` 字段，调用方据此分支，不需要判错误文字。
 */
export interface PlatformErrorLike extends Error {
  readonly kind: PlatformErrorKind
  readonly status: number
}

export function platformError(kind: PlatformErrorKind, message?: string): PlatformErrorLike {
  const fallback = (PLATFORM_ERROR_MESSAGES as Record<string, string | undefined>)[kind] ?? kind
  const error = new Error(message ?? fallback)
  return Object.assign(error, { kind, status: PLATFORM_ERROR_STATUS[kind] })
}

/** 判一个错误是不是 `platformError()` 造的（跨包、跨 realm 都安全：只看形状）。 */
export function isPlatformError(value: unknown): value is PlatformErrorLike {
  const candidate = value as Partial<PlatformErrorLike> | null | undefined
  return (
    typeof candidate === "object" &&
    candidate !== null &&
    typeof candidate.kind === "string" &&
    Object.prototype.hasOwnProperty.call(PLATFORM_ERROR_STATUS, candidate.kind)
  )
}

export function requirePrincipal(context: HttpContext): LoginPrincipal {
  const principal = context.principal
  if (principal === undefined || principal === null) throw platformError("authentication")
  return principal
}

/**
 * 权限判断：`permissions` 里含该权限，或 `roles` 里含该角色即通过。
 *
 * 与平台 `checkRole` 的语义一致（超管兜底由调用方按 `roles` 自行声明，这里不硬编码
 * `super_admin`：那是业务约定，不是接口层的事）。
 */
export function hasAnyGrant(principal: LoginPrincipal, required: readonly string[]): boolean {
  if (required.length === 0) return true
  const owned = new Set<string>([...principal.permissions, ...principal.roles])
  return required.some((item) => owned.has(item))
}

/**
 * 没有装配任何鉴权插件时的上下文：匿名。
 *
 * 放在 shared 而不是 backend：它只是三个字段的冻结字面量，不依赖 Cordis；
 * 前端拼「匿名预览」与后端路由层的起点要**同一份**语义。
 */
export const ANONYMOUS_CONTEXT: HttpContext = Object.freeze({
  principal: null,
  visitTenantId: null,
  accessToken: null,
})

/**
 * 造一个登录主体。字段顺序与 Kotlin `LoginPrincipal` 一致，便于对照审查。
 *
 * `permissions` / `roles` 传数组或 Set 都行：Kotlin 侧是 `Set<String>`，
 * 后端判断只关心「有没有」，不关心顺序与重复。
 *
 * 纯函数、浏览器安全 —— 契约测试与服务端内部调用都要造主体，
 * 让它只在 `backend/` 里出现会逼测试去 import 带 Cordis 的入口（并因此把
 * 服务端运行时拖进前端产物的依赖图）。
 */
export function principal(input: {
  userId: number
  userType?: number
  tenantId?: number | null
  permissions?: Iterable<string>
  roles?: Iterable<string>
}): LoginPrincipal {
  return {
    userId: input.userId,
    userType: input.userType ?? 0,
    tenantId: input.tenantId ?? null,
    permissions: [...(input.permissions ?? [])],
    roles: [...(input.roles ?? [])],
  }
}

/**
 * 绕过统一信封的标记：返回**原始文本 + 内容类型**，由信封层原样交给客户端。
 *
 * 与 {@link rawRouteResponse} 的分工：那个包装完整的 `Response`（有状态码、有头、有字节，
 * 服务下载 / 206 这类端点）；这个只带 `body` + `contentType`，给「正文是文本、但要换一个
 * Content-Type 且不能套 `{code,data,msg}`」的端点 —— 设备 Thing Description 下载就是这种
 * （`application/td+json`）。
 */
export const RAW_RESPONSE_MARK = "__zjarlinRawResponse"

export interface RawResponsePayload {
  readonly body: string
  readonly contentType: string
}

/** 把一个「正文 + 内容类型」标成原样返回。 */
export function rawResponse(body: string, contentType: string): Record<string, unknown> {
  return { [RAW_RESPONSE_MARK]: { body, contentType } satisfies RawResponsePayload }
}

/** 判 {@link rawResponse} 的形状；不是这种载荷就是 `undefined`。 */
export function asRawResponse(payload: unknown): RawResponsePayload | undefined {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return undefined
  const value = (payload as Record<string, unknown>)[RAW_RESPONSE_MARK]
  if (value === null || typeof value !== "object") return undefined
  const candidate = value as Record<string, unknown>
  if (typeof candidate.body !== "string" || typeof candidate.contentType !== "string") return undefined
  return { body: candidate.body, contentType: candidate.contentType }
}

/** 造一个已登录的 `HttpContext`（服务端内部调用、测试用）。 */
export function httpContext(
  principalInput: LoginPrincipal,
  options: { visitTenantId?: number | null; accessToken?: string | null } = {},
): HttpContext {
  return {
    principal: principalInput,
    visitTenantId: options.visitTenantId ?? principalInput.tenantId ?? null,
    accessToken: options.accessToken ?? null,
  }
}

/**
 * 「处理器自己产出了完整的 `Response`」的标记形状。
 *
 * ## 为什么需要它
 *
 * 旧协议的信封层（`system-api` 的 `LegacyHttpApplication`）对每个处理器的返回值
 * 都做一次 `successEnvelope(payload)` + `JSON.stringify`。这对 `{id, name}` 这类
 * 载荷是对的，对**文件字节**是灾难：`JSON.stringify(new Uint8Array([1,2,3]))`
 * 得到 `{"0":1,"1":2,"2":3}`，而状态码 `206` / 头 `Content-Range` / `ETag` 全被抹掉。
 *
 * 所以「字节端点」需要一条明确旁路：处理器返回 `Response` → 路由层把它包成这个
 * 形状 → 适配器原样交给调用方。**不能**靠 `instanceof Response` 一路传下去：
 * 信封层拿到的类型是 `unknown`，而「一个恰好是 `Response` 的业务返回值」与
 * 「要求原样返回」在运行时同形，判据必须显式。
 *
 * 判据是 `=== true` 的属性而不是 `instanceof`（跨 realm / 跨打包器都安全），
 * 与 `RouteApp.__routeApp` 同一手法。
 */
export interface RawRouteResponse {
  readonly __rawResponse: true
  readonly response: Response
}

/** 把一个 `Response` 标成「原样返回」。 */
export function rawRouteResponse(response: Response): RawRouteResponse {
  return { __rawResponse: true, response }
}

/**
 * **JSON 数字 token 的原文保真**：解析一段 JSON 原文，但让每个数字在之后的
 * 序列化里还原成原文的字节。
 *
 * ## 为什么它是**线协议**能力，不是某个功能包的
 *
 * 响应从处理器回到客户端要经过**两次** JSON 往返：
 *
 * | 段 | 谁做 | 丢什么 |
 * | --- | --- | --- |
 * | 处理器 → Elysia | `JSON.stringify` 写正文 | 若值只是 JS `number`，19 位整数早被舍 |
 * | Elysia → 适配器 | `RouteApp.handle` 的 `parseJson(text)` 再解析一遍 | `rawJSON` 标记若有，就在这里丢 |
 * | 适配器 → 客户端 | `jsonResponse()` 再 `JSON.stringify` 一次 | —— |
 *
 * 中间那次「解析回来」是最容易漏的一环：单看处理器或单看信封层都测不出问题，
 * 症状是**便宜的**那条路径（Elysia 直出）对、真实路径（经适配器）错，
 * 而两者的用例各自都能绿。
 *
 * 所以判据放在 `shared/`，三处共用同一份：{@link parseJsonPreservingNumbers} 给
 * 「库里读到的 JSON 原文」（`iot-device` 的遥测/操作记录）、
 * {@link parseJsonTextPreservingNumbers} 给「线上一段 JSON 正文」（路由适配器）。
 * 各写一份的后果不是多几行，是**同一条数据在两条路径上给出两个值**。
 *
 * ## 谁需要它
 *
 * 只有读侧把 JSON 列投影成**文本**、或者在这里拿到的是线上**原文**时才成立。
 * `pg` 若已把 `jsonb` 解析成 JS 对象，原文已经没了，补不回来 —— 那时本条退回
 * 朴素解析（不静默给出错值：19 位整数会被舍，但至少不是「看起来对的另一个数」）。
 */
export function parseJsonPreservingNumbers(value: unknown): unknown {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (text.length === 0) return null
  const raw = rawJsonFactory()
  if (raw === null) return JSON.parse(text)
  return JSON.parse(text, preservingReviver(raw) as never)
}

/**
 * 与 {@link parseJsonPreservingNumbers} 同判据，但**宽容**：坏 JSON 回原串。
 *
 * 这是路由适配器要的那一条（`RouteApp.handle` 把处理器正文读回来那一处）：
 * 处理器可能返回纯文本（`return 'ok'`），Elysia 原样写出，适配器读回来时它不是 JSON。
 * 那条路径必须保持那个字符串 —— 不能因为「想保真数字」把非 JSON 响应变成 `null`。
 *
 * 空串另外给 `null`：适配器原本就是 `text.length === 0 ? null : parseJson(text)`。
 */
export function parseJsonTextPreservingNumbers(text: string): unknown {
  if (text.length === 0) return null
  try {
    return parseJsonPreservingNumbers(text)
  } catch {
    return text
  }
}

/**
 * 取一个「保真数字」的**数值**（`JSON.rawJSON` 标记 → `number`）。
 *
 * 判据函数（信封、错误标记、状态码）读的是**语义**，不是原文。而经过
 * {@link parseJsonTextPreservingNumbers} 之后，`404`、`businessCode: 100200300` 这类
 * 数字可能被包成 `{ rawJSON: "404" }` —— 直接用 `typeof value === 'number'` 判断会
 * 判成「不是数字」，症状是**错误信封不再被认出来**（HTTP 200 里塞着错误体，
 * 或者 `NOT_HANDLED` 变成一次正常返回）。所以判据一侧统一走这里。
 *
 * 普通 `number` 原样返回；标记对象解出 `rawJSON` 再 `Number(...)`；其余给 `undefined`。
 * 注意它只用于**判据**，对外输出仍然靠标记本身保原文 —— 不要把解出来的值写回响应。
 */
export function jsonNumberValue(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'object' && value !== null && 'rawJSON' in value) {
    const raw = (value as { rawJSON?: unknown }).rawJSON
    if (typeof raw !== 'string') return undefined
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

/**
 * 「保真数字」标记（{@link parseJsonPreservingNumbers} 的产物）→ **原文 token**。
 *
 * 与 {@link jsonNumberValue} 的分工：那个回答「这个值在数值上是什么」（判据用），
 * 这个回答「这个值在原文里写的是什么」（转文本用）。两件事在 DTO 里是分开的：
 * `Integer` / `Double` 字段要数值，`String` 字段拿到同一个数字 token 时 Jackson
 * 给的是**token 原文**（`{"port": 2121000000000000009}` 读进 `port: String` 是
 * `"2121000000000000009"`）。
 *
 * 只认**标记本身**（`JSON.rawJSON` 产物的原型是 `null`、只有一个 `rawJSON` 串），
 * 不认普通对象 —— 一个真的存成 `{"rawJSON":"9"}` 的 jsonb 文档不能被当成标记，
 * 否则读侧会把用户数据当成框架元信息。
 */
export function jsonTokenText(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  if (Object.getPrototypeOf(value) !== null) return undefined
  if (!Object.prototype.hasOwnProperty.call(value, 'rawJSON')) return undefined
  const raw = (value as { rawJSON?: unknown }).rawJSON
  return typeof raw === 'string' ? raw : undefined
}

/**
 * **请求体**里的整数原文保真（旁表）：解析结果**形状不变**，原文记在旁边。
 *
 * ## 为什么请求侧需要它
 *
 * 响应侧的原文保真是 {@link parseJsonPreservingNumbers}（库里的 JSONB 原文 → 逐字节
 * 写回去）。请求侧是**反方向**的同一个问题，但后果更重：
 *
 * | 提交 | `JSON.parse` 之后 | 后果 |
 * | --- | --- | --- |
 * | `{"id":8120000000000000123}` | `8120000000000000000` | 主键指向**另一个 id**：`create` 落下另一行、`upsert` 把别的行改了、`list-by-condition` 查错行 |
 * | `{"id":2120767884497321984}` | `2120767884497322000` | 同上 |
 * | `{"config":{"a":2120767884497321984}}` | `{a: 2120767884497322000}` | 落进 `jsonb` 列的原文已经变形 |
 *
 * 白名单式地「只修 id 字段」不够：雪花号会出现在主键、`*Ids`、`jsonb` 内嵌文档、
 * `creatorId` 等任何位置，而**每一处都要求原文**。所以判据只有一条、放在最上游。
 *
 * ## 为什么记在**旁表**，而不是把值换成标记对象（2026-12-04 实测推翻的上一版）
 *
 * 上一版把 19 位整数换成不透明标记对象（`JSON.rawJSON()` 或自定义类）。它在
 * 「只读 `Long` 列」的端点上是对的，但**任何一处「这个值是不是容器」的判据都会翻**：
 * 全仓有 **207 处** `typeof x === 'object'`，判的是「对象进文本列 → 400」
 * 「关联必须是对象」这类**协议形状**。标记对它们一律呈现为「对象」，于是同一份
 * 请求体在 JVM 与 TS 上给出不同状态码 —— 实测（同一份库 `wt_tele_probe`，
 * `:48271` ↔ `:48262`，14 种列 × 值组合）：
 *
 * | 提交 | JVM | 标记方案 | 旁表方案 |
 * | --- | --- | --- | --- |
 * | `device/create {"ratedCurrent":8120000000000000123}` | 200，落 `8.12e+18` | **400**（回归） | 200，同 JVM |
 * | `product/create {"name":8120000000000000123}` | 200，落那串 19 位 | **400**（回归） | 200，落 19 位 |
 * | `device/create {"latitude":8120000000000000123}` | 500（PG 收不下） | **400** | 500，同 JVM |
 *
 * 「让 207 处判据逐个认识标记」不是可选项：那是一张**永远补不全**的清单，而漏一处
 * 的症状是「特定列的特定输入」回错状态码 —— 比精度本身更难查。所以标记**不在值上**：
 *
 * - 解析结果与朴素解析**完全同形**（19 位整数仍是那个舍过的 `number`），
 *   所有类型判据、所有 `JSON.stringify` 落库路径**一行都不用改**；
 * - 原文记在 {@link integerTextTable}（`WeakMap<父容器, Map<槽位, 原文>>`），
 *   谁需要精确值谁就问 {@link exactIntegerTextAt}。
 *
 * 代价是**只有显式查过表的地方**拿到精确值。这比「静默改变全仓类型判据」好：
 * 一个没接上的读取器表现为「这一列仍用舍过的值」（与修复前同症状、可测），
 * 而不是「另一列的协议形状变了」（症状在别处、不可测）。
 *
 * ## 判据的三条
 *
 * 1. token 原文匹配 `^-?\d+$`（`1.0` / `1e21` 不是整数 token，不碰）；
 * 2. `!Number.isSafeInteger(value)`（安全整数经 `number` 中转本来就不变）；
 * 3. 运行期 reviver 拿得到 `context.source`（拿不到就退化成朴素解析 —— 原文已经
 *    没了，不产生一半新形状）。
 */
export function parseJsonPreservingIntegers(text: string): unknown {
  if (!integerTextFidelityAvailable()) return JSON.parse(text)
  return JSON.parse(text, exactIntegerReviver(null))
}

/**
 * 数字 token 的原文索引：`父容器 → 槽位 → 原文`，**所有**数字 token 都记。
 *
 * ## 与旁表（{@link exactIntegerTextAt}）的分工
 *
 * 两者是同一棵树上的两份索引，判据不同：
 *
 * | 索引 | 记什么 | 谁用 |
 * | --- | --- | --- |
 * | 旁表 `integerTextTable` | 只有「经 `number` 中转会变」的整数 token | 落库取值（19 位主键、`jsonb` 内嵌号） |
 * | 本索引 | **每一个**数字 token（`1` / `1.0` / `1e0` / 19 位） | 区分 `IntNode` 与 `DoubleNode` 的地方（枚举序号：`{"kind":1}` 收、`{"kind":1.0}` 400） |
 *
 * 为什么不让需要「所有 token」的那一侧自己去 `JSON.parse`：两次解析出来的是
 * **两棵不同的树**，`WeakMap` 的键对不上（`assembly-controller.ts` 的
 * `receiveIndexedBody` 踩过，注释还写在那里）。所以必须同一次解析、同时交回。
 */
export interface NumberSources {
  /** 父容器 → 槽位 → 原文（数组槽位是**下标字符串**）。 */
  readonly slots: WeakMap<object, ReadonlyMap<string, string>>
  /** 数组父容器（槽位必须能当数组下标用）。 */
  readonly arrays: WeakSet<object>
}

/** {@link parseJsonPreservingIntegers} 的「带原文索引」版本；一次解析、两份索引。 */
export function parseJsonWithNumberSources(text: string): {
  readonly value: unknown
  readonly sources: NumberSources
} {
  const sources: NumberSources = {
    slots: new WeakMap<object, ReadonlyMap<string, string>>(),
    arrays: new WeakSet<object>(),
  }
  if (!integerTextFidelityAvailable()) {
    return { value: JSON.parse(text), sources }
  }
  return { value: JSON.parse(text, exactIntegerReviver(sources)), sources }
}

/**
 * 父容器 → 槽位 → **整数原文**。只有「经 `number` 中转会变」的整数字面量在里面。
 *
 * 键是**父容器引用**（对象或数组），所以整棵树被 GC 掉时索引跟着走，不会泄漏、
 * **也不会跨请求**：这是它比「值 → 原文」那张全局表更硬的地方（后者会把前一个请求
 * 的原文套到后一个请求里恰好舍成同一个 `number` 的字面量上 —— 数据损坏，不是 400）。
 */
const integerTextTable = new WeakMap<object, Map<string, string>>()

/**
 * reviver：只**记录**不安全整数字面量的原文，返回值原样交回。
 *
 * `this` 是**重建后的父容器**、且自底向上调用，所以「父容器 + 槽位」在解析当刻
 * 就能算准：对象槽位是键名（reviver 的 `key`），数组槽位是下标
 * （`Array.prototype.indexOf`，reviver 不给下标）。整棵树与它的索引因此天然对齐 ——
 * 不需要第二次解析，也不会踩「两次 `JSON.parse` 出来的对象是两个引用、`WeakMap`
 * 对不上」那个坑（本仓在 `assembly-controller.ts` 的 `receiveIndexedBody` 踩过，
 * 注释就写在那里）。
 */
function exactIntegerReviver(sources: NumberSources | null) {
  return function reviver(
    this: unknown,
    key: string,
    node: unknown,
    context?: JsonSourceContext,
  ): unknown {
    if (typeof node !== 'number') return node
    const source = context?.source
    if (typeof source !== 'string') return node
    const parent = this
    if (parent === null || typeof parent !== 'object') return node
    // 槽位就是 reviver 的 `key`：对象里是属性名，数组里是**下标字符串**。
    // 不要用 `parent.indexOf(node)` 代替 —— 相邻的两个 19 位编号可能舍成同一个
    // `number`（`[8120000000000000101, 8120000000000000101]` 与舍到同一值的一对），
    // 那时 `indexOf` 会给第一个下标，后一个槽位就永远查不到原文。
    const slot = key
    if (sources !== null) {
      // 「所有数字 token」那一份：枚举序号判据要用（`1` 与 `1.0` 在值上看不出差别）。
      if (Array.isArray(parent)) sources.arrays.add(parent)
      let all = sources.slots.get(parent)
      if (all === undefined) {
        all = new Map()
        sources.slots.set(parent, all)
      }
      ;(all as Map<string, string>).set(slot, source)
    }
    // 「经 number 会变」的那一份：落库取值要用。判据见
    // {@link parseJsonPreservingIntegers} 上方的三条。
    if (Number.isSafeInteger(node) || !/^-?\d+$/.test(source)) return node
    let slots = integerTextTable.get(parent)
    if (slots === undefined) {
      slots = new Map()
      integerTextTable.set(parent, slots)
    }
    slots.set(slot, source)
    return node
  }
}

/**
 * 从「**解析出来的父容器** + 槽位」取原文 —— 请求侧读取器拿精确值的唯一入口。
 *
 * 两个参数正好是大多数读取器已有的东西：`legacyBodyLong(body, 'id')` 的 `body` 与
 * `'id'`、`Object.entries(condition)` 的 `condition` 与键名、数组元素的父数组与下标。
 *
 * ## 为什么没有「只按值反查」的入口（实测否决过）
 *
 * 拿一个裸 `number` 去全局表里查原文，有两条致命性质：**跨请求污染**（前一个请求的
 * 原文套到后一个请求里恰好舍成同一个数的字面量上）与**同树歧义**（两个相距 < 1024
 * 的 19 位编号舍成同一个 `number`）。两条都是**数据损坏**，不是 400。槽位索引
 * 天然没有这两个问题。
 *
 * `undefined` 表示「这个位置不是 19 位整数字面量」—— 调用方必须退回既有判据
 * （`String(value)` / `Math.trunc(value)` / 400），**不要**猜。
 */
export function exactIntegerTextAt(parent: unknown, slot: string | number): string | undefined {
  if (parent === null || typeof parent !== 'object') return undefined
  return integerTextTable.get(parent)?.get(String(slot))
}

/**
 * 把「旁表记着原文」的那棵树写成 JSON 文本，**19 位整数还原成原文**。
 *
 * ## 为什么需要它（`JSON.stringify` 会把旁表绕过去）
 *
 * 旁表方案的代价是「形状不变」：`config` / `displayConfig` 这类 `jsonb` 列靠
 * `JSON.stringify(body)` 落库，函数只看得到舍过的 `number`，旁表在这条路上等于不存在。
 * 实测（`wt_tele_probe`）：`{"displayConfig":{"big":2121000000000000009}}` 在 JVM 上
 * 落 `…009`，只用 `JSON.stringify` 会落 `…000` —— 静默的数据损坏，比 400 更坏。
 *
 * 这里用 `JSON.stringify` 的 replacer 把槽位对上旁表：命中且「朴素写法 ≠ 原文」
 * 时返回 `JSON.rawJSON(原文)`，让 19 位整数按数字字面量写出去（不是字符串 ——
 * `jsonb` 列里类型必须是 number，JVM 侧按 `jsonb_typeof = 'number'` 查询）。
 *
 * ## 边界
 *
 * - 运行期没有 `JSON.rawJSON`（老 Node）→ 回退成 `JSON.stringify(value)`，
 *   与修复前同行为（旁表本来就记不到原文，两者一致）；
 * - 走 replacer 时**不要去查 `toJSON` 过渡对象**：`Date` 之类会被 `toJSON` 换成字符串，
 *   那时 `this` 已经是 `{...}` 的临时对象，旁表查不到 → 原样写。这是正确结果。
 */
export function stringifyJsonPreservingIntegers(value: unknown): string {
  const rawJson = rawJsonFactory()
  if (rawJson === null || !integerTextFidelityAvailable()) {
    return JSON.stringify(value) ?? 'null'
  }
  const text = JSON.stringify(value, function replacer(this: unknown, key: string, node: unknown) {
    if (typeof node !== 'number' || Number.isSafeInteger(node)) return node
    const parent = this
    if (parent === null || typeof parent !== 'object') return node
    const original = integerTextTable.get(parent)?.get(key)
    if (original === undefined) return node
    // 两种写法一致就写普通数字：`rawJSON` 的对象对 `toEqual` / `typeof` 仍是不透明对象，
    // 能在不必要时避免它是没有代价的。
    if (JSON.stringify(node) === original) return node
    return rawJson(original)
  })
  return text ?? 'null'
}

let sourceAvailability: boolean | undefined

/**
 * 请求体解析层是否**真的**记下了原文（判据用）。
 *
 * `false` 表示运行期 reviver 拿不到 `context.source`（老 Node / 老 Bun），
 * 此时旁表恒空、{@link exactIntegerTextAt} 一律 `undefined`（= 与修复前同行为）。
 */
export function integerTextFidelityAvailable(): boolean {
  if (sourceAvailability !== undefined) return sourceAvailability
  // 判据只有一处：拿一个数字试一次。比「有没有 `JSON.rawJSON`」准确 ——
  // 本方案**不需要** `rawJSON`（值不改形状），只需要 reviver 的第三参。
  try {
    let seen: string | undefined
    const probe = (_key: string, node: unknown, context?: JsonSourceContext): unknown => {
      if (typeof node === 'number') seen = context?.source
      return node
    }
    JSON.parse('-1', probe as never)
    sourceAvailability = typeof seen === "string"
  } catch {
    sourceAvailability = false
  }
  return sourceAvailability
}

/** 运行期是否具备 `JSON.rawJSON`（以及 reviver 的 `source` 访问）。 */
export function jsonSourceFidelityAvailable(): boolean {
  return rawJsonFactory() !== null
}

/** reviver 里拿到的第三个参数（ES2025）。标准库里还没有这个类型。 */
interface JsonSourceContext {
  /** 当前值的 **JSON 原文 token**（仅对原始类型给出）。 */
  readonly source?: string
}

type RawJsonFactory = (text: string) => unknown

function rawJsonFactory(): RawJsonFactory | null {
  const factory = (JSON as unknown as { rawJSON?: unknown }).rawJSON
  return typeof factory === 'function' ? (factory as RawJsonFactory) : null
}

/**
 * **Jackson 的数字写法**：把 JSON 原文里的一个数字 token 变得与 JVM 侧逐字节相同。
 *
 * ## 为什么不能「原文照搬」（实测推翻了这个更简单的假设）
 *
 * 第一版这里是「每个数字都包成原文」，在 `wt_tele_probe` 上与 JVM 对拍后发现浮点全错。
 * JVM 的规则是**按类型分叉**的（`ObjectMapper` 读 `jsonb` 的结果）：
 *
 * | 原文 token | 读成 | 写出 | 本仓「原文照搬」 |
 * | --- | --- | --- | --- |
 * | `9223372036854775807` | `Long` | `9223372036854775807` | 同 ✓ |
 * | `1000000000000000000000`（22 位） | `BigInteger` | 原样 | 同 ✓ |
 * | `1.50` | `Double` | `1.5` | `1.50` ✗ |
 * | `20.0` | `Double` | `20.0` | `20.0` ✓（碰巧） |
 * | `2.5000` | `Double` | `2.5` | `2.5000` ✗ |
 * | `1e-7`（jsonb 存 `0.0000001`） | `Double` | `1.0E-7` | `0.0000001` ✗ |
 * | `1.2345678901234567890123` | `Double` | `1.2345678901234567` | 原文 ✗ |
 *
 * 也就是说：**整数**是精确的（`Long` / `BigInteger`），**小数**一律过 `double` 再按
 * `Double.toString()` 写。后者与 `JSON.stringify(number)` 多数时候相同，但在两处不同 ——
 * 整数值的浮点要带 `.0`（`100.0` 不是 `100`），科学计数法要大写 `E` 且尾数必有小数位
 * （`1.0E-7` 不是 `1e-7`）。
 *
 * ## 判据：只在「两种写法不同」时才打标记
 *
 * 标记是**不透明对象**（`typeof` 不是 `number`、`!== 0`、`toEqual(0)` 不成立），
 * 所以能保持普通 `number` 就保持 —— 否则所有数值判据都会静默失效（实测：字节通道的
 * `{head:[0,255,16]}` 三条用例直接红，`code === 0` 这类判断也全部变假）。
 *
 * 于是本函数只在 `JSON.stringify(JS 值) !== JVM 写法` 时返回标记，其余返回普通数字。
 */
function preservingReviver(raw: RawJsonFactory) {
  return function reviver(
    this: unknown,
    _key: string,
    node: unknown,
    context?: JsonSourceContext,
  ): unknown {
    if (typeof node !== 'number' || context?.source === undefined) return node
    const jvmText = jacksonNumberText(context.source)
    if (jvmText === null) return node
    // 两种写法一致 → 普通数字（保住所有数值判据）；不一致 → 让序列化写 JVM 的那一串。
    if (JSON.stringify(node) === jvmText) return node
    return raw(jvmText)
  }
}

/** 数字 token 是不是「整数写法」（无小数点、无指数）。 */
const INTEGER_TOKEN = /^-?\d+$/

/**
 * JSON 原文里的数字 token → **JVM 写出的那一串**；不是合法数字时给 `null`。
 *
 * - 整数写法：按十进制写法原样（`Long` / `BigInteger` 都是精确的，不经过 double）；
 * - 小数 / 指数写法：先 `Number()` 再 {@link javaDoubleText}。
 */
export function jacksonNumberText(token: string): string | null {
  if (INTEGER_TOKEN.test(token)) return token === '-0' ? '0' : token
  const value = Number(token)
  if (!Number.isFinite(value)) return null
  return javaDoubleText(value)
}

/**
 * `java.lang.Double.toString(double)` 的逐字节等价物。
 *
 * 判据（JDK 规范 + 实测 `wt_tele_probe`）：
 *
 * | 区间 | 写法 | 例 |
 * | --- | --- | --- |
 * | `0` | `0.0` / `-0.0` | |
 * | `1e-3 <= \|d\| < 1e7` | 十进制，**至少一位小数** | `100.0`、`2.5`、`0.001` |
 * | 其余 | 科学计数法：`d.dddE±e`，**大写 E、无前导零、至少一位小数** | `1.0E-7`、`1.0E7` |
 *
 * 有效位取**最短往返表示**（`toExponential()` 无参就是它），与 JDK 的
 * `Double.toString` 是同一个算法族 —— 两边的数在 double 上相同，最短表示就相同。
 */
export function javaDoubleText(value: number): string {
  if (Number.isNaN(value)) return 'NaN'
  if (value === Infinity) return 'Infinity'
  if (value === -Infinity) return '-Infinity'
  if (value === 0) return Object.is(value, -0) ? '-0.0' : '0.0'
  const sign = value < 0 ? '-' : ''
  // `toExponential()` 无参 = 最短往返表示，形如 `1.2345678901234567e+0` / `1e-7`。
  const [mantissa = '', exponentPart = '0'] = Math.abs(value).toExponential().split('e')
  const digits = mantissa.replace('.', '')
  const exponent = Number(exponentPart)
  // `1e-3 <= |d| < 1e7` 等价于 `-3 <= exponent < 7`（digits 的首位是 10^exponent 位）。
  if (exponent >= -3 && exponent < 7) {
    const integerLength = exponent + 1
    if (integerLength <= 0) {
      return `${sign}0.${'0'.repeat(-integerLength)}${digits}`
    }
    if (digits.length <= integerLength) {
      // 整数值：JDK 仍带一位小数（`100.0` 而不是 `100`）。
      return `${sign}${digits}${'0'.repeat(integerLength - digits.length)}.0`
    }
    return `${sign}${digits.slice(0, integerLength)}.${digits.slice(integerLength)}`
  }
  const fraction = digits.length > 1 ? digits.slice(1) : '0'
  return `${sign}${digits.slice(0, 1)}.${fraction}E${exponent}`
}

/** 判 {@link RawRouteResponse} 的形状。 */
export function isRawRouteResponse(value: unknown): value is RawRouteResponse {
  const candidate = value as Partial<RawRouteResponse> | null | undefined
  return typeof candidate === "object" && candidate !== null && candidate.__rawResponse === true
}
