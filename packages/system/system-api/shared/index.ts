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

/**
 * 旧管理端「没有可用身份」的统一文案。
 *
 * 逐字取自 Kotlin `RestPermissionAuthorization.kt` 的 `INVALID_TOKEN_MESSAGE`：
 * 缺令牌与令牌验签失败在 JVM 上是**同一句**话，前端也按这一句判断「该跳登录了」。
 * 放在 `shared/` 而不是各自写一遍：适配器网关、宿主上下文解析器、单元测试都要
 * 引用它，三处各写一份的结果是同一件事出现三种措辞。
 */
export const LEGACY_INVALID_TOKEN_MESSAGE = '未登录或令牌已失效'

/**
 * 旧协议请求的上下文来源，由宿主实现。
 *
 * 三个方法对应 JVM 的三段**互不重叠**的职责，不能合成一个：
 *
 * | 方法 | Kotlin 侧 | 何时跑 |
 * | --- | --- | --- |
 * | `validate` | `TenantContextValidation`（`onCall`） | **所有**请求，路由匹配之前 |
 * | `anonymous` | `allowAnonymous` 分支 | 公开路由，不读 `Authorization` |
 * | `authenticated` | `ApiRequestSecurity` 的验签 | 命中受保护路由之后 |
 *
 * 为什么 `validate` 必须单独存在：182 实测 `GET /nope` 带 `tenant-id: abc` 回的是
 * 租户头的报错，而不是 404 —— 租户头校验发生在**路由之前**。而带垃圾令牌打
 * `/admin-api/nope` 回 404，说明验签发生在**路由之后**。两个校验的先后顺序不同，
 * 合成一个「先验租户再验令牌」的方法会让后者也提前到路由之前，于是
 * 「未知路径 + 过期令牌」从 404 变成 401，客户端会误以为会话失效而清掉登录态。
 */
export interface SystemRequestContextResolver {
  /** 只校验与租户相关的请求头（`tenant-id` / `visit-tenant-id`），不读令牌。 */
  validate(headers: Headers): void
  authenticated(headers: Headers): Promise<CallContext>
  anonymous(headers: Headers): CallContext
}

/**
 * 旧管理端统一响应信封。
 *
 * `code` 是 `number` 而不是窄联合：除了平台那七个码（0 / 400 / 401 / 403 / 404 /
 * 409 / 500），JVM 的 `BusinessException` 还会把它设成**业务码**
 * （`1002002000` 这类，见 `UserConstants.kt`），HTTP 仍是 200。
 *
 * 曾经写成 `0 | 400 | … | 500`，那时所有端点都只回平台码，联合还能当文档用。
 * 角色写侧一接上就露馅了：`ROLE_NOT_EXISTS = 1002002000` 既不在联合里、也
 * 不该被它拦住 —— 前端就是按这些具体数字分支的（`code === 1002002005` 提示
 * 「超管不能改」）。窄联合挡住的不是错误用法，而是**契约本身**。
 *
 * 类型放宽后靠两件事守住形状：`failureEnvelope()` 是唯一的构造入口（只收
 * `number` + 文案），`errors.ts` 的 `LegacyCode` 仍是七个平台码的穷尽联合
 * —— 平台错误到信封的映射依旧受编译器检查，放宽只影响业务码那一侧的注入点。
 */
export interface LegacyEnvelope<T> {
  readonly code: number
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
  /**
   * 本模块在 Kotlin 侧**真实注册过**的全部 `(方法, 路径)`。
   *
   * 必须声明而不是让适配器「先调 `handle`，据返回值猜」：旧协议的次序是
   * **路由匹配 → 鉴权 → 参数解析**，三者中间不能插队。适配器只有先独立算出
   * 「这条请求命中哪条路由、需不需要主体」，才能在模块读库或解析参数**之前**
   * 拦下匿名请求。让 `handle` 自己报「没命中」再补鉴权，必然已经晚了 ——
   * `/system/dept/list?status=abc` 会先解析出 400，而 JVM 回的是 401。
   *
   * 声明还要覆盖**尚未迁移**的端点（写侧、Excel）：它们在 Kotlin 上是真实路由，
   * 匿名探测得到的响应是 401 而不是 404。若只声明已实现的那部分，`handle` 返回
   * `NOT_HANDLED` → 404，匿名探针就能靠 401/404 的差别把端点表读出来。
   *
   * 声明与实际实现是否一致由各包的用例守住（「声明的每条路由都能被 `handle`
   * 认领，或明确列在未迁移清单里」），不靠人记。
   */
  readonly routes: readonly LegacyRouteSpec[]
  /** 处理一条请求；不归本模块处理时返回 {@link NOT_HANDLED}。 */
  handle(input: LegacyRouteRequest): Promise<unknown>
}

/**
 * 一条已注册的旧协议路由。
 *
 * 一个元素只表达**一个方法**：`/system/dept/list` 的 `GET` 与 `POST`
 * （前者是别名、后者是 `list-by-condition`）在 Kotlin 上是两个独立的
 * `Route` 对象，合成一条 `methods: ['GET','POST']` 会让「路径存在但方法不对」
 * 这个 405 分支失去判据。
 */
export interface LegacyRouteSpec {
  /** 大写 HTTP 方法。`HEAD` 不用写：Ktor 的 `AutoHeadResponse` 由 `GET` 派生。 */
  readonly method: string
  /**
   * 绝对路径（已去掉 `API_PREFIX`）。
   *
   * `:name` 段表示动态段（例如 `/runtime-crud/:code/page`）。区别只在
   * **方法不匹配时**的出口：Ktor 对静态路径回 `405` 空体，对含动态选择器的
   * 路径因为「这个 method 的叶子根本不存在」而回 `404`（182 实测
   * `DELETE /runtime-crud/orders/page` → 404）。
   */
  readonly path: string
  /** 允许匿名访问；缺省（含 `false`）表示必须先有主体。 */
  readonly anonymous?: boolean
}
