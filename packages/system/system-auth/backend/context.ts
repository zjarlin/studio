import {
  platformError,
  type CallContext,
  type LoginPrincipal,
} from '@zjarlin/platform-http/shared'
import type { AuthRepository, SessionClaims } from './types.ts'
import type { JwtTokenService } from './tokens.ts'

const TENANT_SWITCH_PERMISSION = 'GET:/system/tenant/**'
const WILDCARD_PERMISSION = '*:*'
const LEGACY_CLIENT_WILDCARD = '*:*:*'

export interface ParsedTenantHeaders {
  readonly tenantId: number | null
  readonly visitTenantId: number | null
}

/** 请求级认证解析器，REST 与 tRPC 共用。 */
export interface RequestContextResolver {
  authenticated(headers: Headers): Promise<CallContext>
  anonymous(headers: Headers): CallContext
}

/** 每次受保护请求都回查持久会话，避免注销、禁用和改密后的旧令牌继续工作。 */
export class AuthenticationContextResolver implements RequestContextResolver {
  constructor(
    private readonly tokens: Pick<JwtTokenService, 'verifyAccess'>,
    private readonly repository: Pick<AuthRepository, 'assertSession'>,
  ) {}

  async authenticated(headers: Headers): Promise<CallContext> {
    const token = bearerToken(headers)
    if (token === null) {
      return this.anonymous(headers)
    }
    const claims = await this.verify(token)
    await this.assertActive(claims)
    return buildCallContext(headers, claims.principal, token)
  }

  anonymous(headers: Headers): CallContext {
    return buildCallContext(headers, null, null)
  }

  private async verify(token: string): Promise<SessionClaims> {
    try {
      return await this.tokens.verifyAccess(token)
    } catch {
      throw platformError('authentication', '未登录')
    }
  }

  private async assertActive(claims: SessionClaims): Promise<void> {
    try {
      await this.repository.assertSession(claims, Math.floor(Date.now() / 1000))
    } catch {
      throw platformError('authentication', '未登录')
    }
  }
}

export function parseTenantHeaders(headers: Headers): ParsedTenantHeaders {
  return {
    tenantId: parseIntegerHeader(headers, 'tenant-id'),
    visitTenantId: parseIntegerHeader(headers, 'visit-tenant-id'),
  }
}

export function buildCallContext(
  headers: Headers,
  principal: LoginPrincipal | null,
  accessToken: string | null,
): CallContext {
  return buildCallContextFromTenant(headers, principal, accessToken, parseTenantHeaders(headers))
}

export function buildCallContextFromTenant(
  headers: Headers,
  principal: LoginPrincipal | null,
  accessToken: string | null,
  tenant: ParsedTenantHeaders,
): CallContext {
  if (principal !== null && tenant.tenantId !== null && tenant.tenantId !== principal.tenantId) {
    throw platformError('authorization', '您无权访问该租户的数据')
  }
  if (principal !== null && tenant.visitTenantId !== null && tenant.visitTenantId !== principal.tenantId) {
    if (!canSwitchTenant(principal)) {
      throw platformError('authorization', '您无权切换租户')
    }
  }
  return {
    principal,
    visitTenantId: tenant.visitTenantId ?? tenant.tenantId ?? principal?.tenantId ?? null,
    accessToken,
  }
}

export function bearerToken(headers: Headers): string | null {
  const authorization = headers.get('authorization')?.trim()
  if (authorization === undefined || authorization.length === 0) {
    return null
  }
  const match = /^Bearer\s+(.+)$/i.exec(authorization)
  return match?.[1]?.trim() || null
}

function canSwitchTenant(principal: LoginPrincipal): boolean {
  return principal.permissions.includes(TENANT_SWITCH_PERMISSION)
    || principal.permissions.includes(WILDCARD_PERMISSION)
    || principal.permissions.includes(LEGACY_CLIENT_WILDCARD)
}

function parseIntegerHeader(headers: Headers, name: string): number | null {
  const value = headers.get(name)
  if (value === null || value.trim().length === 0) {
    return null
  }
  if (!/^-?\d+$/.test(value.trim())) {
    throw platformError('validation', `请求头 ${name} 必须是整数`)
  }
  const number = Number(value)
  if (!Number.isSafeInteger(number)) {
    throw platformError('validation', `请求头 ${name} 必须是整数`)
  }
  return number
}
