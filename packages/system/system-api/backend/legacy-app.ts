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
    throw platformError('notFound', '请求资源不存在')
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
      throw platformError('notFound', '请求资源不存在')
    }
    return pathname.slice(prefix.length) || '/'
  }

  private errorResponse(error: unknown): Response {
    if (isPlatformError(error)) {
      return jsonResponse(failureEnvelope(error.status as 400 | 401 | 403 | 404 | 409 | 500, error.message), error.status)
    }
    const normalized = normalizeError(error)
    return jsonResponse(failureEnvelope(normalized.code, normalized.message), normalized.status)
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
