/**
 * 浏览器可安全 import 的那一半：procedure 命名、平台错误码到 tRPC 错误码的映射、
 * 以及对 Kotlin `platform-core` 里 `CallContext` / `LoginPrincipal` 的逐字对齐。
 *
 * 这里刻意**不导出任何 `@trpc/server` 或 `@deepseek-ai/cordis` 类型**：
 * `frontend/` 的页面要拼 procedure 名、要判错误码，它不需要把服务端运行时拉进浏览器产物。
 *
 * 也**禁止**写 `export *`：`backend/index.ts` 顶层的 `name` / `provide` / `Config` 是
 * Cordis 插件元数据，被同名导出顶掉会让插件永远 PENDING。
 */

/** tRPC 的默认挂载前缀。改这里等于改所有客户端的 baseUrl 尾部（`…/trpc`）。 */
export const HTTP_ENDPOINT = "/trpc"

/** procedure 名的段分隔符，与 tRPC 的嵌套 router 展开规则一致。 */
export const PROCEDURE_SEPARATOR = "."

/**
 * 拼 procedure 名（`procedureName("iot", "assembly", "latest")` → `"iot.assembly.latest"`）。
 *
 * 业务代码**不要**手写字面量：拼错一个字母在 tRPC 侧就是一个 404，
 * 而 404 的表面症状可以是「拿不到数据」「按钮没反应」「权限被拒」，看不出是拼写问题。
 * 空段自动丢弃，便于按可选条件拼接（`procedureName("a", cond && "b")`）。
 */
export function procedureName(...segments: readonly (string | false | null | undefined)[]): string {
  return segments.filter((segment): segment is string => typeof segment === "string" && segment.length > 0).join(PROCEDURE_SEPARATOR)
}

/** 拆回段数组；空名得到空数组而不是 `[""]`。 */
export function procedureSegments(name: string): string[] {
  return name.length === 0 ? [] : name.split(PROCEDURE_SEPARATOR)
}

/** 前缀匹配按**整段**比较：`procedureNameStartsWith("iot.a.b", "iot.a")` 为真，`"iot.ab"` 不为真。 */
export function procedureNameStartsWith(name: string, prefix: string): boolean {
  if (prefix.length === 0) return true
  if (name === prefix) return true
  return name.startsWith(prefix + PROCEDURE_SEPARATOR)
}

/**
 * tRPC 的 procedure 名、嵌套 router 的 key 都直接进 URL 路径段，因此不能含 `/`；
 * `.` 是段分隔符，`. ` 空白、控制字符会被 `new URL()` 编码成别的东西。
 *
 * 实测（`@trpc/server@11.28.3`）：中文字符、`-`、`_`、空格在内存 router 里能注册成功，
 * 但空格经 URL 序列化后是 `%20`，反查失败，表现为 404 —— 所以闸门放在注册侧，
 * 而不是等线上出现「路由存在但打不通」。
 */
const PROCEDURE_KEY_PATTERN = /^[A-Za-z0-9_\-\u4e00-\u9fa5]+$/

/** 单个段是否合法（空段永远不合法）。 */
export function isProcedureSegment(value: unknown): value is string {
  return typeof value === "string" && PROCEDURE_KEY_PATTERN.test(value)
}

/** 整条 procedure 名是否合法：逐段校验。 */
export function isProcedureName(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0) return false
  return procedureSegments(value).every((segment) => isProcedureSegment(segment))
}

/**
 * Kotlin `PlatformException.code` 的取值（`platform-core/PlatformExceptions.kt`）。
 *
 * 这些是**HTTP 状态码语义**，被直接复用到 tRPC 的错误码上，不是自造的枚举。
 */
export const PLATFORM_ERROR_STATUS = {
  validation: 400,
  authentication: 401,
  authorization: 403,
  notFound: 404,
  conflict: 409,
} as const

export type PlatformErrorKind = keyof typeof PLATFORM_ERROR_STATUS

/**
 * Kotlin 的默认文案，逐字保留。
 *
 * 为什么不让调用方各自写：前端有按文案做分支的历史（例如 401 跳登录），
 * 换一套文案不会报错，只会让「跳登录」静默失效。
 */
export const PLATFORM_ERROR_MESSAGES = {
  authentication: "未登录",
  authorization: "没有该操作权限",
  notFound: "请求资源不存在",
  /** 唯一/外键/非空约束；与 Kotlin `runtime-crud` 的 `数据约束冲突` 同义。 */
  conflict: "数据约束冲突",
} as const

/**
 * tRPC 的错误码字符集（`@trpc/server` 的 `TRPC_ERROR_CODE_KEY` 子集）。
 *
 * 只列本包会产生的那些：多写一个用不到的码等于给自己留一条没测过的分支。
 */
export const TRPC_ERROR_CODES = [
  "BAD_REQUEST",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "PRECONDITION_FAILED",
  "INTERNAL_SERVER_ERROR",
] as const

export type PlatformTrpcErrorCode = (typeof TRPC_ERROR_CODES)[number]

/** HTTP 状态码 → tRPC 错误码。未列出的 5xx 一律 `INTERNAL_SERVER_ERROR`。 */
export function trpcCodeOfStatus(status: number): PlatformTrpcErrorCode {
  switch (status) {
    case 400:
      return "BAD_REQUEST"
    case 401:
      return "UNAUTHORIZED"
    case 403:
      return "FORBIDDEN"
    case 404:
      return "NOT_FOUND"
    case 409:
      return "CONFLICT"
    case 412:
      return "PRECONDITION_FAILED"
    default:
      return status >= 500 ? "INTERNAL_SERVER_ERROR" : "BAD_REQUEST"
  }
}

/** 平台错误种类 → tRPC 错误码（`trpcCodeOfStatus` 的语义版，避免调用方记数字）。 */
export function trpcCodeOfKind(kind: PlatformErrorKind): PlatformTrpcErrorCode {
  return trpcCodeOfStatus(PLATFORM_ERROR_STATUS[kind])
}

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
 * 单次调用的安全与租户上下文，逐字对齐 Kotlin `CallContext`。
 *
 * `visitTenantId` 默认等于 `principal.tenantId`，只有获得授权的跨租户代访问才不同。
 * `accessToken` 仅服务端内部使用（透传给同应用的内部请求），不写进响应与日志。
 *
 * 这里是**普通对象**而不是 class：它要跨 tRPC 边界序列化给 `frontend/`，
 * 带方法的实例在 JSON 里会悄悄丢方法，症状是「本地调用能用、走 HTTP 就报 undefined 不是函数」。
 */
export interface CallContext {
  readonly principal?: LoginPrincipal | null
  readonly visitTenantId?: number | null
  readonly accessToken?: string | null
}

/** 取本次调用实际访问的租户；两者都没有时返回 `null`（而不是 `undefined`，便于 `=== null` 判断）。 */
export function visitTenantIdOf(context: CallContext): number | null {
  return context.visitTenantId ?? context.principal?.tenantId ?? null
}

/** 本次调用的用户 id；未登录得到 `null`。 */
export function userIdOf(context: CallContext): number | null {
  return context.principal?.userId ?? null
}

/**
 * 要求已登录，返回非空主体。
 *
 * 抛的是普通 `Error` 而不是 `TRPCError`：`shared/` 不依赖 `@trpc/server`，
 * 由 `backend/errors.ts` 把这类语义错误转成 tRPC 错误码。语义错误带 `kind` 字段，
 * 后端据此选码，不需要在前端判错误文字。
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

export function requirePrincipal(context: CallContext): LoginPrincipal {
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
