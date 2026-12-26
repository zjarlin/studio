import { describe, expect, test } from 'bun:test'
import { JwtTokenService } from '../backend/tokens.ts'
import type { AuthTokenConfig } from '../backend/types.ts'

/**
 * `JwtTokenService` 的签发 / 验签往返。
 *
 * 这里只钉一件事：**空租户可以签发**。修前 `issue()` 遇到
 * `tenantId == null` 直接抛「登录主体缺少租户」，于是注册（新用户尚无租户）
 * 与任何空租户主体在协议上直接 500 —— 而 Kotlin 的
 * `JwtTokenService.createToken` 是 `principal.tenantId?.let { claim(...) }`：
 * 照常签发，只是省略那个 claim。空租户不再抛错是注册端点能跑通的前提。
 */

const CONFIG: AuthTokenConfig = {
  JWT_SECRET: 'test-secret-key-for-token-tests',
  JWT_ISSUER: 'zjarlin-test',
  JWT_AUDIENCE: 'zjarlin-test-audience',
  JWT_ACCESS_TOKEN_SECONDS: 600,
  JWT_REFRESH_TOKEN_SECONDS: 1200,
}

function service(): JwtTokenService {
  return new JwtTokenService(CONFIG)
}

describe('JWT 签发：空租户', () => {
  test('tenantId 为 null 时照常签发，验签后仍是 null', async () => {
    const tokens = service()
    const pair = await tokens.issue({
      userId: 42,
      userType: 2,
      tenantId: null,
      permissions: [],
      roles: [],
    })
    expect(pair.accessToken.length).toBeGreaterThan(0)
    expect(pair.refreshToken).not.toBe(pair.accessToken)

    const access = await tokens.verifyAccess(pair.accessToken)
    expect(access.principal).toEqual({
      userId: 42,
      userType: 2,
      tenantId: null,
      permissions: [],
      roles: [],
    })
    expect(access.tokenType).toBe('access')

    const refresh = await tokens.verifyRefresh(pair.refreshToken)
    expect(refresh.principal.tenantId).toBeNull()
    expect(refresh.sessionId).toBe(access.sessionId)
  })

  test('省略 tenantId 字段本身：claim 里没有这个键', async () => {
    const tokens = service()
    const pair = await tokens.issue({
      userId: 42,
      userType: 2,
      tenantId: null,
      permissions: [],
      roles: [],
    })
    // 直接看载荷：`jwtVerify` 已验签，这里只为证明「没有这个 claim」，
    // 而不是「有但读出来是 null」—— 两者在 Kotlin 上分别是「不写」与「写 null」。
    const [, payload] = pair.accessToken.split('.')
    const decoded = JSON.parse(
      Buffer.from(payload ?? '', 'base64url').toString('utf8'),
    ) as Record<string, unknown>
    expect('tenantId' in decoded).toBe(false)
    expect(decoded.userId).toBe(42)
    expect(decoded.userType).toBe(2)
  })

  test('tenantId 为 undefined 时同样可以签发', async () => {
    const tokens = service()
    const pair = await tokens.issue({
      userId: 7,
      userType: 1,
      permissions: ['a'],
      roles: ['r'],
    })
    const claims = await tokens.verifyAccess(pair.accessToken)
    expect(claims.principal.tenantId).toBeNull()
    expect(claims.principal.permissions).toEqual(['a'])
    expect(claims.principal.roles).toEqual(['r'])
  })
})

describe('JWT 签发：非空租户保持原行为', () => {
  test('tenantId 原样往返（十进制字符串）', async () => {
    const tokens = service()
    const pair = await tokens.issue({
      userId: 7,
      userType: 1,
      tenantId: '2002',
      permissions: ['orders:read'],
      roles: ['operator'],
    })
    const claims = await tokens.verifyAccess(pair.accessToken)
    expect(claims.principal.tenantId).toBe('2002')
  })

  test('access 与 refresh 的 tokenType 各自正确：拿刷新令牌当访问令牌是认证错误', async () => {
    const tokens = service()
    const pair = await tokens.issue({
      userId: 7,
      userType: 1,
      tenantId: '2002',
      permissions: [],
      roles: [],
    })
    let caught: unknown
    try {
      await tokens.verifyAccess(pair.refreshToken)
    } catch (error) {
      caught = error
    }
    expect((caught as { kind?: string } | undefined)?.kind).toBe('authentication')
  })
})
