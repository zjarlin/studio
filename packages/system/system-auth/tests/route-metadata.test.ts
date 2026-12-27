import { describe, expect, test } from 'bun:test'
import { routeSpecsOf, type RouteSpec } from '@zjarlin/platform-http/backend'
import {
  authHttpPlugin,
  captchaHttpPlugin,
  FixtureAuthRepository,
  profileHttpPlugin,
} from '../backend/index.ts'
import { AuthenticationServiceImpl } from '../backend/service.ts'
import type { AuthConfig, AuthSmsApi, AuthUser, RegistrationApi } from '../backend/types.ts'

/**
 * 认证三张路由表的**接口文档元数据**判据（`summary` + `tags`）。
 *
 * ## 与 `route.test.ts` 的分工
 *
 * `route.test.ts` 里那条 `toEqual` 已经逐字断言了三张表 —— 它守的是
 * 「端点集合与匿名标注不变」。这里守的是那张表断言不了的**性质**：
 *
 * 1. 十一条标题**互不相同**（复制上一行忘改文案是这里最容易犯的错，
 *    结果只是接口库里两张卡片同名，没有任何功能症状）；
 * 2. 六条匿名端点的 `anonymous` 与文档字段**同时**存在 —— Elysia 的 `detail`
 *    是单槽，拆成两处写会让后者整个替换前者。「标了匿名却仍然 401」是这条
 *    唯一的痕迹，而它会当场让登录页不可用；
 * 3. 分栏只有一个词，且**跨三个 `routeKey` 一致**：`/system/user/profile`
 *    这个路径前缀容易让人以为是 `system-user` 包的地盘（那不是），
 *    按前缀分栏会让「我要改密码」在两个分栏里各找一遍。
 *
 * ## 为什么用假仓库
 *
 * 三张路由表的构造只要一个 `AuthenticationServiceImpl` 实例，handler 不会被调用。
 * 与 `route.test.ts` 用同一套最小端口实现，但不复用它的 helper：那个文件的自述
 * 是「协议契约」，将来它改夹具时不该连带改这一份。
 */

const CONFIG: AuthConfig = {
  JWT_SECRET: 'test-secret-key-for-metadata-tests',
  JWT_ISSUER: 'zjarlin-test',
  JWT_AUDIENCE: 'zjarlin-test-audience',
  JWT_ACCESS_TOKEN_SECONDS: 600,
  JWT_REFRESH_TOKEN_SECONDS: 1200,
  DEFAULT_TENANT_ID: '2002',
}

const USER: AuthUser = {
  userId: 7,
  username: 'operator',
  password: 'encoded:secret',
  nickname: '操作员',
  tenantId: '2002',
  userType: 1,
  status: 1,
  roles: ['operator'],
  permissions: ['orders:read'],
  depts: ['研发部'],
  deptIds: ['11'],
}

/** 与 `BunPasswordVerifier` 同语义的最小实现；本文件一次都不会用到它。 */
const PASSWORDS = {
  async verify(plain: string, encoded: string): Promise<boolean> {
    return encoded === `encoded:${plain}`
  },
  async hash(plain: string): Promise<string> {
    return `encoded:${plain}`
  },
}

/** 短信端口：本文件只读路由表，不会调用它。 */
const SMS: AuthSmsApi = {
  async sendCode() { return true },
  async login() {
    return { userId: 0, accessToken: '', refreshToken: '', expiresTime: 0 }
  },
  async resetPassword() { return true },
}

function auth(): AuthenticationServiceImpl {
  return new AuthenticationServiceImpl(new FixtureAuthRepository(USER), CONFIG, PASSWORDS)
}

/**
 * 注册端口的假实现：本文件只读路由表，`register` 一次都不会被调用。
 *
 * 有它才是**生产装配**的路由形状：`system-user` 的 `UserRegistrationService`
 * 登记了 `@Single(RegistrationProvider)`，所以线上 `/register` 是存在的。
 */
const REGISTRATION: RegistrationApi = {
  async register() {
    return { userId: '42', userType: 2, tenantId: null }
  },
}

/** 默认三张表（11 条），与 `route.test.ts` 的无 provider 基线同形。 */
function allRoutes(): readonly RouteSpec[] {
  const service = auth()
  return [
    ...routeSpecsOf(authHttpPlugin(service, SMS)),
    ...routeSpecsOf(profileHttpPlugin(service)),
    ...routeSpecsOf(captchaHttpPlugin()),
  ]
}

/** 生产形状：注册端口在场，多一条 `/system/auth/register`。 */
function allRoutesWithRegistration(): readonly RouteSpec[] {
  const service = auth()
  return [
    ...routeSpecsOf(authHttpPlugin(service, SMS, REGISTRATION)),
    ...routeSpecsOf(profileHttpPlugin(service)),
    ...routeSpecsOf(captchaHttpPlugin()),
  ]
}

describe('认证包的接口文档元数据', () => {
  test('十一条端点全部有中文标题，分栏跨三个 routeKey 恒为「认证」', () => {
    const routes = allRoutes()

    // 7 + 3 + 1：与 `route.test.ts` 的 `toEqual` 同一个端点数。这里再钉一次
    // 是为了让「下面这个循环只跑了 3 次」也能被发现。
    expect(routes).toHaveLength(11)
    for (const route of routes) {
      const id = `${route.method} ${route.path}`
      expect(typeof route.summary).toBe('string')
      expect((route.summary ?? '').trim().length).toBeGreaterThan(0)
      // 数组逐字断言：多写一个 tag 会让同一条端点在接口库里出现在两个分栏下。
      expect({ id, tags: route.tags }).toEqual({ id, tags: ['认证'] })
    }
  })

  test('十一条标题互不相同：十一个动作，没有复制粘贴出来的重名', () => {
    const summaries = allRoutes().map((route) => route.summary ?? '')

    expect(new Set(summaries).size).toBe(11)
  })

  test('六条匿名端点的 anonymous 与文档字段同时存在（单槽 detail 只能合并）', () => {
    const routes = allRoutes()
    const anonymous = routes.filter((route) => route.anonymous === true)

    // 逐条列出**路径**而不是只数个数：`detail` 被第二个对象覆盖时，那条端点会
    // 同时丢掉 anonymous 与标题 —— 数个数只能说明「少了六条里的一条」，
    // 列出来才能直接指出是哪一条。
    expect(anonymous.map((route) => `${route.method} ${route.path}`)).toEqual([
      'POST /system/auth/login',
      'POST /system/auth/refresh-token',
      'POST /system/auth/send-sms-code',
      'POST /system/auth/sms-login',
      'POST /system/auth/reset-password',
      'GET /system/captcha/config',
    ])
    // 匿名端点也必须**有**标题：Elysia 的 detail 是单槽，「合并」写错的方向
    // 有两个 —— 丢掉 anonymous（变成 401）与丢掉 summary（文档里回落到
    // operationId）。上面那条只拦得住前者。
    for (const route of anonymous) {
      expect({ id: `${route.method} ${route.path}`, tags: route.tags }).toEqual({
        id: `${route.method} ${route.path}`,
        tags: ['认证'],
      })
      expect((route.summary ?? '').trim().length).toBeGreaterThan(0)
    }
  })

  test('非匿名端点一个 anonymous 都不带：认证包只有那六条是公开的', () => {
    const routes = allRoutes()
    const protectedRoutes = routes.filter((route) => route.anonymous !== true)

    expect(protectedRoutes.map((route) => `${route.method} ${route.path}`)).toEqual([
      'POST /system/auth/logout',
      'GET /system/auth/get-permission-info',
      'GET /system/user/profile/get',
      'PUT /system/user/profile/update',
      'PUT /system/user/profile/update-password',
    ])
  })

  test('profile 三条的分栏不是「个人中心」也不是「用户」：它属于认证包', () => {
    const tags = routeSpecsOf(profileHttpPlugin(auth())).map((route) => route.tags)

    // `/system/user/profile` 这个前缀与 `system-user` 包的 `/system/user` 长得很像，
    // 而它们属于两个不同的包、两个不同的 Controller。按前缀分栏会让改密码的人
    // 在「认证」与「用户」两栏里各找一遍，所以这里把「同属认证」写成断言。
    for (const tag of tags) {
      expect(tag).toEqual(['认证'])
    }
  })
})

describe('认证包的接口文档元数据：注册端口在场时', () => {
  test('十二条端点，注册那条也在「认证」分栏且标题唯一', () => {
    const routes = allRoutesWithRegistration()

    // 11 + 1：注册端口缺席时是上面的 11 条基线；这里多出来的必须**只有**注册一条。
    expect(routes).toHaveLength(12)
    for (const route of routes) {
      const id = `${route.method} ${route.path}`
      expect({ id, tags: route.tags }).toEqual({ id, tags: ['认证'] })
    }
    const summaries = routes.map((route) => route.summary ?? '')
    expect(new Set(summaries).size).toBe(12)
    expect(summaries).toContain('用户注册')
  })

  test('注册是匿名端点：匿名清单里多这一条', () => {
    const anonymous = allRoutesWithRegistration()
      .filter((route) => route.anonymous === true)
      .map((route) => `${route.method} ${route.path}`)

    expect(anonymous).toEqual([
      'POST /system/auth/login',
      'POST /system/auth/refresh-token',
      'POST /system/auth/send-sms-code',
      'POST /system/auth/sms-login',
      'POST /system/auth/reset-password',
      'POST /system/auth/register',
      'GET /system/captcha/config',
    ])
  })

  test('注册之后仍只有那三条受保护端点，注册不能变成受保护', () => {
    const protectedRoutes = allRoutesWithRegistration()
      .filter((route) => route.anonymous !== true)
      .map((route) => `${route.method} ${route.path}`)

    expect(protectedRoutes).toEqual([
      'POST /system/auth/logout',
      'GET /system/auth/get-permission-info',
      'GET /system/user/profile/get',
      'PUT /system/user/profile/update',
      'PUT /system/user/profile/update-password',
    ])
  })
})
