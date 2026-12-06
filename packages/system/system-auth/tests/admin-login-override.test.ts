import { describe, expect, test } from 'bun:test'
import { FixtureAuthRepository } from '../backend/fixture-repository.ts'
import { AuthenticationServiceImpl } from '../backend/service.ts'
import type { AuthUser } from '../backend/types.ts'

const DATABASE_PASSWORD = 'fixture-database-password'
const OVERRIDE_PASSWORD = 'fixture-recovery-password'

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
