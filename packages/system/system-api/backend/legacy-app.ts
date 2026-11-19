import {
  isPlatformError,
  platformError,
  type CallContext,
  type LoginPrincipal,
} from '@zjarlin/platform-http/shared'
import {
  NOT_HANDLED,
  type LegacyRouteModule,
  type LegacyRouteRequest,
  type SystemAuthApi,
  type SystemRequestContextResolver,
  type SystemRuntimeApi,
} from '../shared/index.ts'
import { failureEnvelope, jsonResponse, successEnvelope } from './envelope.ts'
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
      const path = this.routePath(request)
      const context = await this.contextOf(request, path)
      const payload = await this.dispatch(request, context, path)
      return jsonResponse(successEnvelope(payload))
    } catch (error) {
      return this.errorResponse(error)
    }
  }

  private async contextOf(request: Request, path: string): Promise<CallContext> {
    if (this.isPublicRequest(request, path)) {
      return this.options.contexts.anonymous(request.headers)
    }
    return this.options.contexts.authenticated(request.headers)
  }

  private isPublicRequest(request: Request, path: string): boolean {
    return (request.method === 'GET' && path === '/system/captcha/config')
      || (request.method === 'POST' && (path === '/system/auth/login' || path === '/system/auth/refresh-token'))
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

  /** 内建端点：认证、个人资料与 runtime CRUD，本仓所有宿主都要有。 */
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
      const principal = requirePrincipal(context)
      return this.options.auth.permissionInfo(principal.userId)
    }
    if (request.method === 'GET' && path === '/system/user/profile/get') {
      const principal = requirePrincipal(context)
      return this.options.auth.profile(principal.userId)
    }
    if (request.method === 'PUT' && path === '/system/user/profile/update') {
      const principal = requirePrincipal(context)
      const body = await jsonObjectBody(request)
      return this.options.auth.updateProfile(principal.userId, body)
    }
    if (request.method === 'PUT' && path === '/system/user/profile/update-password') {
      const principal = requirePrincipal(context)
      const accessToken = context.accessToken
      if (accessToken === undefined || accessToken === null) {
        throw platformError('authentication', '未登录')
      }
      const body = await jsonObjectBody(request)
      return this.options.auth.updatePassword(
        principal.userId,
        body.oldPassword,
        body.newPassword,
        accessToken,
      )
    }
    if (path === '/runtime-crud/resources' && request.method === 'GET') {
      return this.options.runtime.resources(requirePrincipalContext(context))
    }
    const runtime = /^\/runtime-crud\/([^/]+)\/(metadata|page|create|update|delete)$/.exec(path)
    if (runtime === null) {
      return NOT_HANDLED
    }
    const code = decodeResourceCode(runtime[1] ?? '')
    const operation = runtime[2]
    if (operation === 'metadata' && request.method === 'GET') {
      return this.options.runtime.metadata(code, requirePrincipalContext(context))
    }
    if (operation === 'page' && request.method === 'GET') {
      return this.options.runtime.page(code, requirePrincipalContext(context), recordOf(query))
    }
    if ((operation === 'create' && request.method === 'POST') || (operation === 'update' && request.method === 'PUT')) {
      const input = await jsonObjectBody(request)
      const principalContext = requirePrincipalContext(context)
      if (operation === 'create') {
        return this.options.runtime.create(code, principalContext, input)
      }
      return this.options.runtime.update(code, principalContext, input)
    }
    if (operation === 'delete' && request.method === 'DELETE') {
      const id = query.get('id')?.trim() ?? ''
      if (id.length === 0) {
        throw platformError('validation', '缺少主键')
      }
      return this.options.runtime.delete(code, requirePrincipalContext(context), id)
    }
    return NOT_HANDLED
  }

  private routePath(request: Request): string {
    const pathname = new URL(request.url).pathname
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
    if (error instanceof RouteNotRegistered) {
      return jsonResponse(failureEnvelope(404, error.message), 404)
    }
    if (isPlatformError(error)) {
      return jsonResponse(failureEnvelope(error.status as 400 | 401 | 403 | 404 | 409 | 500, error.message))
    }
    const normalized = normalizeError(error)
    return jsonResponse(failureEnvelope(normalized.code, normalized.message))
  }
}

function requirePrincipal(context: CallContext): LoginPrincipal {
  if (context.principal === undefined || context.principal === null) {
    throw platformError('authentication', '未登录')
  }
  return context.principal
}

function requirePrincipalContext(context: CallContext): CallContext {
  requirePrincipal(context)
  return context
}
