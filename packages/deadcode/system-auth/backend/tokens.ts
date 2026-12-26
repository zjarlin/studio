import { jwtVerify, SignJWT } from 'jose'
import { platformError, type LoginPrincipal } from '@zjarlin/platform-http-contract/shared'
import type { AuthTokenConfig, SessionClaims, TokenPair } from './types.ts'

const ACCESS = 'access'
const REFRESH = 'refresh'
const encoder = new TextEncoder()

interface VerifiedPayload {
  readonly principal: LoginPrincipal
  readonly tokenType: typeof ACCESS | typeof REFRESH
  readonly sessionId: string
  readonly sessionExpiresAt: number
}

/**
 * 与 Kotlin `JwtTokenService` 对齐的 HS256 令牌与按会话撤销实现。
 *
 * 校验失败一律抛**平台认证错误**，与 Kotlin 侧 `verifiedClaims()` 抛
 * `AuthenticationException` 同构。这不是风格问题：旧协议的
 * `/system/auth/refresh-token` 会把未知异常一律当 **500 服务器内部错误**，
 * 于是同一枚已注销令牌在别处是 401、在这条路径上是「后端崩了」。
 * 把「令牌无效 / 已注销」在服务内就判成认证错误，所有入口才对同一枚令牌说同一句话。
 */
export class JwtTokenService {
  private readonly key: Uint8Array
  private readonly revokedSessions = new Map<string, number>()

  constructor(private readonly config: AuthTokenConfig) {
    this.key = encoder.encode(config.JWT_SECRET)
  }

  async issue(principal: LoginPrincipal): Promise<TokenPair> {
    const now = Math.floor(Date.now() / 1000)
    const accessExpiresAt = now + this.config.JWT_ACCESS_TOKEN_SECONDS
    const refreshExpiresAt = now + this.config.JWT_REFRESH_TOKEN_SECONDS
    const sessionId = crypto.randomUUID()
    const sessionExpiresAt = Math.max(accessExpiresAt, refreshExpiresAt)
    const [accessToken, refreshToken] = await Promise.all([
      this.sign(principal, ACCESS, sessionId, accessExpiresAt, sessionExpiresAt),
      this.sign(principal, REFRESH, sessionId, refreshExpiresAt, sessionExpiresAt),
    ])
    return {
      accessToken,
      refreshToken,
      expiresTime: accessExpiresAt * 1000,
    }
  }

  async verifyAccess(token: string): Promise<SessionClaims> {
    return this.verify(token, ACCESS)
  }

  async verifyRefresh(token: string): Promise<SessionClaims> {
    return this.verify(token, REFRESH)
  }

  /** 注销访问令牌所属整套会话，使共享 `sid` 的刷新令牌同时失效。 */
  async revokeAccessToken(token: string): Promise<void> {
    const claims = await this.verify(token, ACCESS, false)
    this.pruneRevoked()
    this.revokedSessions.set(claims.sessionId, claims.sessionExpiresAt)
  }

  private async sign(
    principal: LoginPrincipal,
    tokenType: typeof ACCESS | typeof REFRESH,
    sessionId: string,
    expiresAt: number,
    sessionExpiresAt: number,
  ): Promise<string> {
    return new SignJWT({
      type: tokenType,
      sid: sessionId,
      sessionExpiresAt,
      userId: principal.userId,
      userType: principal.userType,
      // Kotlin `createToken` 是 `principal.tenantId?.let { claim(...) }`：
      // 空租户**照常签发**，只是省略 `tenantId` claim。拒绝签发会让注册
      // （新用户尚无租户）与任何空租户主体在协议上直接 500。
      ...(principal.tenantId === undefined || principal.tenantId === null
        ? {}
        : { tenantId: principal.tenantId }),
      permissions: [...principal.permissions],
      roles: [...principal.roles],
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(this.config.JWT_ISSUER)
      .setAudience(this.config.JWT_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(expiresAt)
      .setJti(crypto.randomUUID())
      .sign(this.key)
  }

  private async verify(
    token: string,
    expectedType: typeof ACCESS | typeof REFRESH,
    rejectRevoked = true,
  ): Promise<SessionClaims> {
    if (token.trim().length === 0) throw platformError('authentication', '令牌不能为空')
    let payload
    try {
      const verified = await jwtVerify(token, this.key, {
        issuer: this.config.JWT_ISSUER,
        audience: this.config.JWT_AUDIENCE,
        algorithms: ['HS256'],
      })
      payload = verified.payload
    } catch (error) {
      const message = expectedType === REFRESH ? '刷新令牌无效' : '访问令牌无效'
      // 原始 jose 异常挂在 `cause` 上供日志排查；对外只暴露稳定文案。
      throw Object.assign(platformError('authentication', message), { cause: error })
    }

    if (payload.type !== expectedType) {
      throw platformError(
        'authentication',
        expectedType === REFRESH ? '刷新令牌类型错误' : '访问令牌类型错误',
      )
    }
    const sessionId = requiredString(payload.sid, '令牌缺少会话编号')
    const sessionExpiresAt = requiredSafeInteger(payload.sessionExpiresAt, '令牌缺少过期时间')
    if (rejectRevoked) {
      this.pruneRevoked()
      if (this.revokedSessions.has(sessionId)) throw platformError('authentication', '令牌已注销')
    }
    return {
      principal: {
        userId: requiredSafeInteger(payload.userId, '令牌缺少用户编号'),
        userType: requiredSafeInteger(payload.userType, '令牌缺少用户类型'),
        tenantId: optionalDecimalText(payload.tenantId, '令牌租户编号无效'),
        permissions: requiredStringArray(payload.permissions),
        roles: requiredStringArray(payload.roles),
      },
      tokenType: expectedType,
      sessionId,
      sessionExpiresAt,
    }
  }

  private pruneRevoked(): void {
    const now = Math.floor(Date.now() / 1000)
    for (const [sessionId, expiresAt] of this.revokedSessions) {
      if (expiresAt <= now) this.revokedSessions.delete(sessionId)
    }
  }
}

function requiredString(value: unknown, message: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw platformError('authentication', message)
  }
  return value
}

function requiredSafeInteger(value: unknown, message: string): number {
  const number = typeof value === 'number' ? value : Number.NaN
  if (!Number.isSafeInteger(number)) throw platformError('authentication', message)
  return number
}

/**
 * 令牌里的租户号必须是十进制文本。
 *
 * 新旧令牌过渡期仍会收到历史上按 JSON 数字签发的租户号；安全整数范围内的
 * 数字可以无损转成文本，超出范围则拒绝 —— 已舍入的数字无法还原，继续使用会
 * 把请求放进另一个合法租户。新签发的令牌始终写字符串。
 */
function optionalDecimalText(value: unknown, message: string): string | null {
  if (value === undefined || value === null) return null
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return value
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value)
  throw platformError('authentication', message)
}

function requiredStringArray(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw platformError('authentication', '令牌权限或角色载荷无效')
  }
  return [...value]
}
