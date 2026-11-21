import { jwtVerify, SignJWT } from 'jose'
import type { LoginPrincipal } from '@zjarlin/platform-http/shared'
import type { AuthenticatedContext, SessionClaims, TokenPair } from './types.ts'

const ACCESS = 'access'
const REFRESH = 'refresh'
const encoder = new TextEncoder()

export interface TokenConfiguration {
  readonly secret: string
  readonly issuer: string
  readonly audience: string
  readonly accessTokenSeconds: number
  readonly refreshTokenSeconds: number
}

/** 只负责 HS256 令牌签名与声明校验；注销状态由 `AuthRepository` 持久化。 */
export class JwtTokenService {
  private readonly key: Uint8Array

  constructor(private readonly config: TokenConfiguration) {
    if (config.secret.length === 0) {
      throw new Error('JWT_SECRET 不能为空')
    }
    this.key = encoder.encode(config.secret)
  }

  issue(
    principal: LoginPrincipal,
    sessionVersion: number,
    sessionId: string = crypto.randomUUID(),
    sessionExpiresAt?: number,
  ): Promise<TokenPair> {
    if (principal.tenantId === undefined || principal.tenantId === null) {
      return Promise.reject(new Error('登录主体缺少租户'))
    }
    const now = Math.floor(Date.now() / 1000)
    const accessExpiresAt = now + this.config.accessTokenSeconds
    const refreshExpiresAt = now + this.config.refreshTokenSeconds
    const persistedExpiresAt = sessionExpiresAt ?? Math.max(accessExpiresAt, refreshExpiresAt)
    return Promise.all([
      this.sign(principal, ACCESS, sessionId, sessionVersion, accessExpiresAt, persistedExpiresAt),
      this.sign(principal, REFRESH, sessionId, sessionVersion, refreshExpiresAt, persistedExpiresAt),
    ]).then(([accessToken, refreshToken]) => ({
      accessToken,
      refreshToken,
      sessionId,
      userId: principal.userId,
      sessionVersion,
      expiresAt: persistedExpiresAt,
      accessExpiresAt,
      expiresTime: accessExpiresAt * 1000,
    }))
  }

  verifyAccess(token: string): Promise<SessionClaims> {
    return this.verify(token, ACCESS)
  }

  verifyRefresh(token: string): Promise<SessionClaims> {
    return this.verify(token, REFRESH)
  }

  /** 认证记录只提供调用上下文，不携带业务用户详情。 */
  contextOf(claims: SessionClaims, accessToken: string): AuthenticatedContext {
    return {
      principal: claims.principal,
      visitTenantId: claims.principal.tenantId ?? null,
      accessToken,
      tenantId: claims.principal.tenantId ?? null,
    }
  }

  private async sign(
    principal: LoginPrincipal,
    tokenType: typeof ACCESS | typeof REFRESH,
    sessionId: string,
    sessionVersion: number,
    expiresAt: number,
    sessionExpiresAt: number,
  ): Promise<string> {
    return new SignJWT({
      type: tokenType,
      sid: sessionId,
      sv: sessionVersion,
      sessionExpiresAt,
      userId: principal.userId,
      userType: principal.userType,
      tenantId: principal.tenantId,
      permissions: [...principal.permissions],
      roles: [...principal.roles],
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(this.config.issuer)
      .setAudience(this.config.audience)
      .setIssuedAt()
      .setExpirationTime(expiresAt)
      .setJti(crypto.randomUUID())
      .sign(this.key)
  }

  private async verify(token: string, expectedType: typeof ACCESS | typeof REFRESH): Promise<SessionClaims> {
    if (token.trim().length === 0) {
      throw new Error('令牌不能为空')
    }
    let payload
    try {
      const verified = await jwtVerify(token, this.key, {
        issuer: this.config.issuer,
        audience: this.config.audience,
        algorithms: ['HS256'],
      })
      payload = verified.payload
    } catch (error) {
      const message = expectedType === REFRESH ? '刷新令牌无效' : '访问令牌无效'
      throw new Error(message, { cause: error })
    }

    if (payload.type !== expectedType) {
      throw new Error(expectedType === REFRESH ? '刷新令牌类型错误' : '访问令牌类型错误')
    }
    return {
      principal: {
        userId: requiredSafeInteger(payload.userId, '令牌缺少用户编号'),
        userType: requiredSafeInteger(payload.userType, '令牌缺少用户类型'),
        tenantId: optionalSafeInteger(payload.tenantId),
        permissions: requiredStringArray(payload.permissions),
        roles: requiredStringArray(payload.roles),
      },
      tokenType: expectedType,
      sessionId: requiredString(payload.sid, '令牌缺少会话编号'),
      sessionVersion: requiredSafeInteger(payload.sv, '令牌缺少会话版本'),
      sessionExpiresAt: requiredSafeInteger(payload.sessionExpiresAt, '令牌缺少过期时间'),
    }
  }
}

function requiredString(value: unknown, message: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(message)
  }
  return value
}

function requiredSafeInteger(value: unknown, message: string): number {
  const number = typeof value === 'number' ? value : Number.NaN
  if (!Number.isSafeInteger(number)) {
    throw new Error(message)
  }
  return number
}

function optionalSafeInteger(value: unknown): number | null {
  if (value === undefined || value === null) {
    return null
  }
  return requiredSafeInteger(value, '令牌租户编号无效')
}

function requiredStringArray(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new Error('令牌权限或角色载荷无效')
  }
  return [...value]
}
