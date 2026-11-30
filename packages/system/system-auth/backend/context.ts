import {
  platformError,
  TENANT_HEADER,
  VISIT_TENANT_HEADER,
  type HttpContext,
  type LoginPrincipal
} from '@zjarlin/platform-http/shared'
import type { JwtTokenService } from './tokens.ts'

const TENANT_SWITCH_PERMISSION = 'GET:/system/tenant/**'
const WILDCARD_PERMISSION = '*:*'
const LEGACY_CLIENT_WILDCARD = '*:*:*'

/** 在业务处理前解析两个租户请求头，非法值立即收敛为 400。 */
export function parseTenantHeaders(headers: Headers): {
  readonly tenantId: number | null
  readonly visitTenantId: number | null
} {
  return {
    tenantId: parseInteger(headers.get(TENANT_HEADER), TENANT_HEADER),
    visitTenantId: parseInteger(headers.get(VISIT_TENANT_HEADER), VISIT_TENANT_HEADER),
  }
}

/** 从 Bearer 令牌恢复登录主体，并合并同一套租户边界规则。 */
export async function buildAuthenticatedHttpContext(
  headers: Headers,
  tokens: Pick<JwtTokenService, 'verifyAccess'>,
): Promise<HttpContext> {
  const token = bearerToken(headers)
  if (token === null) {
    return buildHttpContext(headers, null, null)
  }
  let principal: LoginPrincipal
  try {
    principal = (await tokens.verifyAccess(token)).principal
  } catch {
    throw platformError('authentication', '未登录')
  }
  return buildHttpContext(headers, principal, token)
}

/** 应用与 Kotlin 拦截器一致的租户边界判断，并生成后续业务共用上下文。 */
export function buildHttpContext(
  headers: Headers,
  principal: LoginPrincipal | null,
  accessToken: string | null,
): HttpContext {
  return buildHttpContextFromTenant(headers, principal, accessToken, parseTenantHeaders(headers))
}

/** 使用调用方已解析的租户请求头构造上下文，避免每次请求重复解析。 */
export function buildHttpContextFromTenant(
  headers: Headers,
  principal: LoginPrincipal | null,
  accessToken: string | null,
  tenant: ReturnType<typeof parseTenantHeaders>,
): HttpContext {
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

/** 从请求头读取 Bearer 令牌；缺失时返回 null 交给匿名路由判断。 */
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

function parseInteger(value: string | null, name: string): number | null {
  const normalized = value?.trim()
  if (normalized === undefined || normalized.length === 0) {
    return null
  }
  if (!/^-?\d+$/.test(normalized)) {
    throw platformError('validation', `请求头 ${name} 必须是整数`)
  }
  const number = Number(normalized)
  if (!Number.isSafeInteger(number)) {
    throw platformError('validation', `请求头 ${name} 必须是整数`)
  }
  return number
}
