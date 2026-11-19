import {
  isPlatformError,
  platformError,
  type CallContext,
  type LoginPrincipal,
} from '@zjarlin/platform-http/shared'
import type {
  SystemAuthApi,
  SystemRequestContextResolver,
  SystemRuntimeApi,
} from '../shared/index.ts'
import { failureEnvelope, jsonResponse, successEnvelope } from './envelope.ts'
import { normalizeError } from './errors.ts'

export interface LegacyAppOptions {
  readonly apiPrefix: string
  readonly auth: SystemAuthApi
  readonly runtime: SystemRuntimeApi
  readonly contexts: SystemRequestContextResolver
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
      throw platformError('notFound', '请求资源不存在')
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
    throw platformError('notFound', '请求资源不存在')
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

/** 资源编码来自 URL 路径；非法百分号编码属于客户端参数错误。 */
function decodeResourceCode(encoded: string): string {
  try {
    return decodeURIComponent(encoded)
  } catch {
    throw platformError('validation', '资源编码非法')
  }
}

async function jsonObjectBody(request: Request): Promise<Record<string, unknown>> {
  let value: unknown
  try {
    value = await request.json()
  } catch {
    throw platformError('validation', 'JSON 格式非法')
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw platformError('validation', '请求必须是 JSON 对象')
  }
  return value as Record<string, unknown>
}

function recordOf(query: URLSearchParams): Readonly<Record<string, string>> {
  const result: Record<string, string> = {}
  for (const [key, value] of query) {
    result[key] = value
  }
  return result
}
