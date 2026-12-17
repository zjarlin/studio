/**
 * 平台的**线协议契约**：租户请求头名、信封错误语义、登录主体、一次 HTTP 调用的身份载体，
 * 以及「原样返回」的两个标记形状。
 *
 * ## 为什么它单独成包（从 `platform-http` 拆出来）
 *
 * 这些符号的消费者**与路由框架无关**：
 *
 * - 浏览器侧（`ui-kit` 的 axios 策略层、`@zjarlin/http` 的实现）只取租户头名与成功码，
 *   它们不能、也不该把 Elysia 与 `AsyncLocalStorage` 拉进前端产物；
 * - 后端业务包（`iot-*`、`system-*`、`scada-*` 共 20 多个）取 `HttpContext` /
 *   `platformError` / `visitTenantIdOf`，它们不建路由，只在服务层判身份与抛语义错误；
 * - 契约测试造 `principal()` 夹具，不启动任何服务器。
 *
 * 拆之前它们在 `platform-http/shared` 里，于是「只想取两个字符串」的一方要依赖一个
 * 带 `elysia` 与 `@zjarlin/aspectt` 的包 —— 依赖图上看不出这条限制，只在打浏览器包
 * 或单独检出时现形。现在这条边是**结构事实**：本包零运行时依赖、零 Node 类型。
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

/**
 * 当前 SCADA 工程头。**线协议的一部分，只有这一处定义。**
 *
 * 组态画面数据按 `(tenantId, projectId)` 隔离：前端在切换工程时注入该头，
 * 后端 AspectT 切面据此确定本次请求的工程作用域（缺省时回退租户默认工程）。
 * 出站与入站必须从同一符号取值。
 */
export const SCADA_PROJECT_HEADER = "scada-project-id"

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
 *
 * `tenantId` 反过来必须是**十进制字符串**：租户号在 PostgreSQL 上是 `bigint`，
 * 线上已出现 19 位线程号。它只参与等值过滤与令牌载荷，不参与算术，因此不能在
 * 这一层收窄成 `number` —— 那会在 `Number()` 时舍入，静默落到另一个合法租户。
 */
export interface LoginPrincipal {
  readonly userId: number
  readonly userType: number
  readonly tenantId?: string | null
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
  readonly visitTenantId?: string | null | undefined
  readonly accessToken?: string | null | undefined
}

const TENANT_INT64_MIN = -(1n << 63n)
const TENANT_INT64_MAX = (1n << 63n) - 1n
const TENANT_DECIMAL = /^-?\d+$/

/**
 * 把租户号归一成 `bigint` 的规范十进制文本。
 *
 * HTTP 头、JWT、数据库 `bigint` 和字符串比较此前各自保留原文：`02002` 与 `2002`
 * 在 PostgreSQL 上是同一个租户，在 WebSocket 与关联守卫里却是两个。所有 HTTP
 * 上下文入口走这一份，保证后续 `visitTenantIdOf()` 只交出规范文本。
 */
export function canonicalTenantId(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw platformError('validation', '租户编号超出安全整数范围，必须以十进制字符串传入')
  }
  const text = String(value).trim()
  if (text === '') return null
  if (!TENANT_DECIMAL.test(text)) {
    throw platformError('validation', '租户编号必须是十进制整数')
  }
  const parsed = BigInt(text)
  if (parsed < TENANT_INT64_MIN || parsed > TENANT_INT64_MAX) {
    throw platformError('validation', '租户编号超出 bigint 范围')
  }
  return parsed.toString()
}

/** 取本次调用实际访问的租户；两者都没有时返回 `null`（而不是 `undefined`，便于 `=== null` 判断）。 */
export function visitTenantIdOf(context: HttpContext): string | null {
  return canonicalTenantId(context.visitTenantId ?? context.principal?.tenantId ?? null)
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
  tenantId?: string | null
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
  options: { visitTenantId?: string | null; accessToken?: string | null } = {},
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
 * 旧协议的信封层对每个处理器的返回值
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
 * 与 `Elysia 插件.__routeApp` 同一手法。
 */
export interface RawRouteResponse {
  readonly __rawResponse: true
  readonly response: Response
}

/** 把一个 `Response` 标成「原样返回」。 */
export function rawRouteResponse(response: Response): RawRouteResponse {
  return { __rawResponse: true, response }
}

/** 判 {@link RawRouteResponse} 的形状。 */
export function isRawRouteResponse(value: unknown): value is RawRouteResponse {
  const candidate = value as Partial<RawRouteResponse> | null | undefined
  return typeof candidate === "object" && candidate !== null && candidate.__rawResponse === true
}
