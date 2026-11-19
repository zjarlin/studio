import type { CallContext } from '@zjarlin/platform-http/shared'

/** 旧管理端认证响应保持未知具体类，由 system-auth 包提供实现。 */
export interface SystemAuthApi {
  login(username: unknown, password: unknown): Promise<unknown>
  refresh(refreshToken: unknown): Promise<unknown>
  revoke(accessToken: string | null): Promise<boolean>
  permissionInfo(userId: number): Promise<unknown>
  profile(userId: number): Promise<unknown>
  updateProfile(userId: number, input: unknown): Promise<boolean>
  updatePassword(
    userId: number,
    oldPassword: unknown,
    newPassword: unknown,
    accessToken: string | null,
  ): Promise<boolean>
}

/** runtime CRUD 只暴露 API 适配所需的语义，不泄漏数据库实现。 */
export interface SystemRuntimeApi {
  resources(context: CallContext): Promise<unknown>
  metadata(code: string, context: CallContext): Promise<unknown>
  page(
    code: string,
    context: CallContext,
    query: Readonly<Record<string, string>>,
  ): Promise<unknown>
  create(
    code: string,
    context: CallContext,
    input: Readonly<Record<string, unknown>>,
  ): Promise<unknown>
  update(
    code: string,
    context: CallContext,
    input: Readonly<Record<string, unknown>>,
  ): Promise<unknown>
  delete(code: string, context: CallContext, id: string): Promise<unknown>
}

/** 公共请求解析认证头。无令牌时返回匿名主体，非法令牌时抛平台认证错误。 */
export interface SystemRequestContextResolver {
  authenticated(headers: Headers): Promise<CallContext>
  anonymous(headers: Headers): CallContext
}

/** 旧管理端统一响应信封，成功码固定为零。 */
export interface LegacyEnvelope<T> {
  readonly code: 0 | 400 | 401 | 403 | 404 | 409 | 500
  readonly data: T | null
  readonly msg: string
}

/**
 * 「这条请求不归本模块处理」的哨兵。
 *
 * 为什么不用 `undefined`：REST 的合法响应里 `undefined` 会被 `JSON.stringify` 吞掉，
 * 变成 `{"code":0}`；而 `get-by-ip` 这类端点的**正确**返回值就是「没有地区」
 * （Kotlin `NullBody` → `data: null`）。用同一个值表达「没命中」和「命中但没有值」，
 * 会让路由层把 404 和 200 混成一条不可诊断的分支。
 */
export const NOT_HANDLED: unique symbol = Symbol('system-api.NOT_HANDLED')

/** 交给旧协议路由模块的一次请求。`path` 已去掉 API 前缀。 */
export interface LegacyRouteRequest {
  readonly request: Request
  readonly context: CallContext
  /** 去掉 `API_PREFIX` 后的路径，例如 `/system/area/tree`。 */
  readonly path: string
  readonly query: URLSearchParams
}

/**
 * 旧 `/admin-api/**` 上的一段路由，由功能包实现、宿主装配。
 *
 * 为什么是「模块」而不是让适配器直接 import 每个功能包：适配器在
 * `@zjarlin/system-api`（下层），功能包在上层；反向 import 会成环。宿主只做装配，
 * 把各功能包的模块数组传进来 —— 与 Cordis 的插件装配同构。
 */
export interface LegacyRouteModule {
  /** 接口基址，与 Kotlin `Controller.routeKey` 逐字一致（例如 `/system/area`）。 */
  readonly routeKey: string
  /** 处理一条请求；不归本模块处理时返回 {@link NOT_HANDLED}。 */
  handle(input: LegacyRouteRequest): Promise<unknown>
}
