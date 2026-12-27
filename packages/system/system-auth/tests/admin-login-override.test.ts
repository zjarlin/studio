import { afterEach, describe, expect, test } from 'bun:test'
import { createStaticResolver, installServiceResolver } from '@zjarlin/cordis-ext/resolver'
import { adminLoginPasswordOverrideOf } from '../backend/admin-login-override.ts'
import { ADMIN_USERNAME } from '../backend/password.ts'
import { FixtureAuthRepository } from '../backend/fixture-repository.ts'
import { AuthenticationServiceImpl } from '../backend/service.ts'
import type { AuthUser } from '../backend/types.ts'

const DATABASE_PASSWORD = 'fixture-database-password'
const OVERRIDE_PASSWORD = 'fixture-recovery-password'

const resolverReleases: (() => void)[] = []
afterEach(() => {
  while (resolverReleases.length > 0) resolverReleases.pop()?.()
})

/** 模拟宿主把 `ADMIN_USERNAME` 绑进容器（服务在调用期解析）。 */
function bindAdminUsername(username: string): void {
  resolverReleases.push(installServiceResolver(createStaticResolver([[ADMIN_USERNAME, username]])))
}

function createAuth(
  user: Partial<AuthUser> = {},
  overrideEnabled = true,
): AuthenticationServiceImpl {
  const repository = new FixtureAuthRepository({
    userId: 1,
    username: 'admin',
    password: DATABASE_PASSWORD,
    tenantId: '1',
    userType: 2,
    status: 1,
    roles: [],
    permissions: [],
    ...user,
  })
  return new AuthenticationServiceImpl(
    repository,
    {
      DEFAULT_TENANT_ID: '1',
      JWT_SECRET: 'fixture-secret-for-admin-override-tests',
      JWT_ISSUER: 'test',
      JWT_AUDIENCE: 'test',
      JWT_ACCESS_TOKEN_SECONDS: 60,
      JWT_REFRESH_TOKEN_SECONDS: 120,
      verifyAdminLoginPasswordOverride: overrideEnabled
        ? (password) => password === OVERRIDE_PASSWORD
        : undefined,
    },
    {
      verify: async (password, encoded) => password === encoded,
      hash: async () => { throw new Error('登录不应写入密码') },
    },
  )
}

describe('管理员应急登录', () => {
  test('启用时只接受应急密码', async () => {
    const auth = createAuth()
    await expect(auth.login('admin', OVERRIDE_PASSWORD)).resolves.toMatchObject({ userId: 1 })
    await expect(auth.login('admin', DATABASE_PASSWORD)).rejects.toThrow('账号密码不正确')
  })

  test('停用后只接受数据库密码', async () => {
    const auth = createAuth({}, false)
    await expect(auth.login('admin', DATABASE_PASSWORD)).resolves.toMatchObject({ userId: 1 })
    await expect(auth.login('admin', OVERRIDE_PASSWORD)).rejects.toThrow('账号密码不正确')
  })

  test('应急密码只适用于已存在且启用的管理员账号', async () => {
    const regularAuth = createAuth({ username: 'operator' })
    await expect(regularAuth.login('operator', DATABASE_PASSWORD)).resolves.toMatchObject({ userId: 1 })
    await expect(regularAuth.login('operator', OVERRIDE_PASSWORD)).rejects.toThrow('账号密码不正确')
    await expect(regularAuth.login('admin', OVERRIDE_PASSWORD)).rejects.toThrow('账号密码不正确')
    await expect(createAuth({ status: 0 }).login('admin', OVERRIDE_PASSWORD)).rejects.toThrow('账号被禁用')
  })
})

/**
 * 改名之后应急密码必须跟着**新名字**走。
 *
 * 原先这一支按模块常量 `'admin'` 判定；把管理员登录名改成别的值之后，
 * 常量与库里那一行对不上，症状是「应急密码配了却永远不生效」——
 * 而那是运维在**登不进去**时才用的最后一条路。
 */
describe('管理员应急登录：登录名可配置', () => {
  test('按配置的登录名判定，旧名字不再享有应急密码', async () => {
    bindAdminUsername('zjarlin')
    const renamed = createAuth({ username: 'zjarlin' }, true)
    await expect(renamed.login('zjarlin', OVERRIDE_PASSWORD)).resolves.toMatchObject({ userId: 1 })
    // 换成新名字之后 `admin` 只是一条普通账号：库里有就用库里的口令。
    await expect(createAuth({ username: 'admin' }, true).login('admin', OVERRIDE_PASSWORD))
      .rejects.toThrow('账号密码不正确')
  })

  test('没配登录名时回落 admin（历史部署行为不变）', async () => {
    const legacy = createAuth({ username: 'admin' })
    await expect(legacy.login('admin', OVERRIDE_PASSWORD)).resolves.toMatchObject({ userId: 1 })
  })
})

/**
 * 摘要与比较住在认证包（`adminLoginPasswordOverrideOf`），宿主只搬运配置值。
 *
 * 这两条钉住「空白=关闭」与「配置值两端空白被裁掉」：前者防一次误配把管理员
 * 数据库口令整个旁路掉，后者防「配了应急口令却永远不生效」——那正是运维在
 * 登不进去时才走的最后一条路。
 */
describe('管理员应急登录：配置值 → 校验函数', () => {
  test('未配置、空串与纯空白都关闭应急登录', () => {
    expect(adminLoginPasswordOverrideOf(undefined)).toBeUndefined()
    expect(adminLoginPasswordOverrideOf('')).toBeUndefined()
    expect(adminLoginPasswordOverrideOf('   ')).toBeUndefined()
  })

  test('配置值两端空白被裁掉，口令逐字比较', () => {
    const verify = adminLoginPasswordOverrideOf(`  ${OVERRIDE_PASSWORD}  `)
    expect(verify?.(OVERRIDE_PASSWORD)).toBe(true)
    expect(verify?.(`  ${OVERRIDE_PASSWORD}  `)).toBe(false)
    expect(verify?.(DATABASE_PASSWORD)).toBe(false)
  })
})
