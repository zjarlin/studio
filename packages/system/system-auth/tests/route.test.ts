import { describe, expect, test } from 'bun:test'
import { NOT_HANDLED, type RouteApp } from '@zjarlin/platform-http/backend'
import { isPlatformError, type HttpContext } from '@zjarlin/platform-http/shared'
import {
  authRouteApp,
  captchaRouteApp,
  FixtureAuthRepository,
  profileRouteApp,
} from '../backend/index.ts'
import { AuthenticationServiceImpl } from '../backend/service.ts'
import type { AuthConfig, AuthUser, PasswordHasher, PasswordVerifier } from '../backend/types.ts'

/**
 * 认证端点的路由层用例。
 *
 * 这些断言原本写在 `@zjarlin/system-api` 的 `tests/legacy-app.test.ts` 里，测的是
 * **适配器**替认证端点做路由。认证搬进本包的 `route.ts`（`defineRouteApp` →
 * `new Elysia()`）之后，同一批断言必须跟着搬 —— 否则「`detail.anonymous` 真的
 * 生效」「受保护端点真的 401」这两件事在新位置无人守。
 *
 * 直接 `RouteApp.handle` 而不经过适配器：适配器只负责信封与分发，它的匿名判定
 * 已经有自己的用例；这里要证明的是**本包注册的路由**在被正确上下文调用时行为对。
 * 所以 `context` 由用例显式给出 —— 这正是 `RouteAppRequest.context` 的设计意图。
 */

const CONFIG: AuthConfig = {
  JWT_SECRET: 'test-secret-key-for-route-tests',
  JWT_ISSUER: 'zjarlin-test',
  JWT_AUDIENCE: 'zjarlin-test-audience',
  JWT_ACCESS_TOKEN_SECONDS: 600,
  JWT_REFRESH_TOKEN_SECONDS: 1200,
  DEFAULT_TENANT_ID: 2002,
}

const USER: AuthUser = {
  userId: 7,
  username: 'operator',
  // 假摘要：口令端口由用例注入，不碰 `Bun.password`（不是所有宿主都有它，
  // 而本包的后端半边也会被测试与前端构建图加载 —— 见 `backend/password.ts`）。
  password: 'encoded:secret',
  nickname: '操作员',
  tenantId: 2002,
  userType: 1,
  status: 1,
  roles: ['operator'],
  permissions: ['orders:read'],
  depts: ['研发部'],
  deptIds: ['11'],
}

/**
 * 与 `BunPasswordVerifier` 同语义的最小实现：比对明文前缀，非法摘要返回 false。
 *
 * 一个对象同时满足 verify 与 hash —— 与 `AuthenticationServiceImpl` 现在收的
 * `PasswordVerifier & PasswordHasher` 单端口一致（迁移前是 `{ verifier, hasher }`
 * 两项，而宿主两处传的本来就是**同一个对象**，见该服务构造函数的注释）。
 */
function password(): PasswordVerifier & PasswordHasher {
  return {
    async verify(plain: string, encoded: string): Promise<boolean> {
      return encoded.startsWith('encoded:') && encoded.slice('encoded:'.length) === plain
    },
    async hash(plain: string): Promise<string> {
      return `encoded:${plain}`
    },
  }
}

function service(): AuthenticationServiceImpl {
  return new AuthenticationServiceImpl(
    new FixtureAuthRepository(USER),
    CONFIG,
    password(),
  )
}

const ANONYMOUS: HttpContext = { principal: null, visitTenantId: 2002, accessToken: null }

const AUTHENTICATED: HttpContext = {
  principal: {
    userId: 7,
    userType: 1,
    tenantId: 2002,
    permissions: ['orders:read'],
    roles: ['operator'],
  },
  visitTenantId: 2002,
  accessToken: 'access-token',
}

/** 调一条路由。`raw` 是**未解析**的请求体原文，判据由处理器自己复刻。 */
async function call(
  app: RouteApp,
  path: string,
  init: {
    method?: string
    query?: string
    context?: HttpContext
    raw?: string
    contentType?: string
  } = {},
): Promise<unknown | typeof NOT_HANDLED> {
  const url = `http://localhost/admin-api${path}${init.query === undefined ? '' : `?${init.query}`}`
  const headers: Record<string, string> = {}
  if (init.contentType !== undefined) headers['content-type'] = init.contentType
  const request = new Request(url, {
    method: init.method ?? 'GET',
    headers,
    ...(init.raw === undefined ? {} : { body: init.raw }),
  })
  const result = await app.handle({
    request,
    path,
    query: new URL(request.url).searchParams,
    context: init.context ?? ANONYMOUS,
  })
  return result
}

/** 处理器抛出的平台错误（`{kind,status}` 形状），用来断言文案与类别。 */
async function rejectionOf(promise: Promise<unknown>): Promise<{ kind: string; status: number; message: string }> {
  try {
    await promise
  } catch (error) {
    if (isPlatformError(error)) return error
    throw error
  }
  throw new Error('期望抛错，但调用成功返回了')
}

describe('认证路由：匿名标注来自注册那一行', () => {
  test('login / refresh-token 标了 anonymous，其余端点没有', () => {
    const auth = service()
    expect(authRouteApp(auth).routes).toEqual([
      { method: 'POST', path: '/system/auth/login', anonymous: true },
      { method: 'POST', path: '/system/auth/refresh-token', anonymous: true },
      { method: 'POST', path: '/system/auth/logout' },
      { method: 'GET', path: '/system/auth/get-permission-info' },
    ])
    expect(profileRouteApp(auth).routes).toEqual([
      { method: 'GET', path: '/system/user/profile/get' },
      { method: 'PUT', path: '/system/user/profile/update' },
      { method: 'PUT', path: '/system/user/profile/update-password' },
    ])
    expect(captchaRouteApp().routes).toEqual([
      { method: 'GET', path: '/system/captcha/config', anonymous: true },
    ])
  })

  /**
   * `/system/captcha/{get,check}` 在 JVM 上**根本不存在**（四种方法全 404），
   * 所以这里必须一条都不注册。用 `reserved` 补进去会让它们变成 405（路径存在、
   * 方法不对），与 JVM 分叉 —— 判据见 `backend/route.ts` 的注释。
   */
  test('captcha 只注册 config：get / check 交回 NOT_HANDLED', async () => {
    const app = captchaRouteApp()
    for (const path of ['/system/captcha/get', '/system/captcha/check']) {
      expect({ path, result: await call(app, path) }).toEqual({ path, result: NOT_HANDLED })
    }
    expect(await call(app, '/system/captcha/config')).toEqual({ enabled: false, type: 'blockPuzzle' })
  })
})

describe('认证路由：匿名可登录，受保护端点要主体', () => {
  test('匿名上下文能调 login，并返回令牌', async () => {
    const result = await call(authRouteApp(service()), '/system/auth/login', {
      method: 'POST',
      raw: JSON.stringify({ username: 'operator', password: 'secret' }),
      contentType: 'application/json',
      context: ANONYMOUS,
    }) as { userId: number; accessToken: string; refreshToken: string; expiresTime: number }

    expect(result.userId).toBe(7)
    expect(result.accessToken.length).toBeGreaterThan(0)
    // 访问令牌与刷新令牌是两个不同的 JWT：同一个值会让「用刷新令牌当访问令牌」
    // 这类误用在协议上不可见。
    expect(result.refreshToken).not.toBe(result.accessToken)
  })

  test('匿名上下文调受保护端点是 401「未登录或令牌已失效」', async () => {
    const error = await rejectionOf(call(authRouteApp(service()), '/system/auth/get-permission-info', {
      context: ANONYMOUS,
    }))
    expect(error).toMatchObject({ kind: 'authentication', status: 401, message: '未登录或令牌已失效' })
  })

  test('已登录上下文能读权限快照与个人资料', async () => {
    const auth = service()
    const permission = await call(authRouteApp(auth), '/system/auth/get-permission-info', {
      context: AUTHENTICATED,
    }) as { user: { id: number }; permissions: string[] }
    expect(permission.user.id).toBe(7)
    expect(permission.permissions).toEqual(['orders:read'])

    const profile = await call(profileRouteApp(auth), '/system/user/profile/get', {
      context: AUTHENTICATED,
    }) as { id: number; nickname: string }
    expect(profile).toMatchObject({ id: 7, nickname: '操作员' })
  })

  test('refresh-token 走查询参数，缺失时报「刷新令牌不能为空」', async () => {
    const app = authRouteApp(service())
    const error = await rejectionOf(call(app, '/system/auth/refresh-token', {
      method: 'POST',
      context: ANONYMOUS,
    }))
    expect(error).toMatchObject({ kind: 'validation', status: 400, message: '刷新令牌不能为空' })
  })

  test('注销读上下文里的访问令牌，不接受请求体传入', async () => {
    const result = await call(authRouteApp(service()), '/system/auth/logout', {
      method: 'POST',
      context: { ...AUTHENTICATED, accessToken: null },
    })
    // 无令牌注销是幂等的（Kotlin 同）：返回 true，不是错误。
    expect(result).toBe(true)
  })
})

describe('认证路由：请求体判据是 request.json() 那一套', () => {
  /**
   * 这三条与另外两条通道（`receiveJsonBody` / `receiveTextBody`）的答案**不同**，
   * 是旧协议的实测差异，不是实现瑕疵。具体对照表见 `receiveObjectBody` 的注释。
   *
   * 本组用例的价值在于把「认证端点用错通道」变成红灯：如果哪天有人把这里换成
   * `receiveJsonBody`，第一条的文案就会从 `JSON 格式非法` 变成
   * `请求体缺失、格式错误或 Content-Type 不受支持` —— 前端按文案分支的地方会误判。
   */
  test('空体是 JSON 格式非法，不是「请求体缺失」', async () => {
    const error = await rejectionOf(call(authRouteApp(service()), '/system/auth/login', {
      method: 'POST',
      context: ANONYMOUS,
    }))
    expect(error.message).toBe('JSON 格式非法')
  })

  test('text/plain 也照样解析（receiveObjectBody 不看 Content-Type）', async () => {
    const result = await call(authRouteApp(service()), '/system/auth/login', {
      method: 'POST',
      raw: JSON.stringify({ username: 'operator', password: 'secret' }),
      contentType: 'text/plain',
      context: ANONYMOUS,
    })
    expect(result).toMatchObject({ userId: 7 })
  })

  test('字面量 null 与非对象都归到「请求必须是 JSON 对象」', async () => {
    const app = authRouteApp(service())
    for (const raw of ['null', '[]', '123', '"str"', 'true']) {
      const error = await rejectionOf(call(app, '/system/auth/login', {
        method: 'POST',
        raw,
        contentType: 'application/json',
        context: ANONYMOUS,
      }))
      expect({ raw, message: error.message }).toEqual({ raw, message: '请求必须是 JSON 对象' })
    }
  })

  test('坏 JSON 是 JSON 格式非法', async () => {
    const error = await rejectionOf(call(authRouteApp(service()), '/system/auth/login', {
      method: 'POST',
      raw: '{"username":',
      contentType: 'application/json',
      context: ANONYMOUS,
    }))
    expect(error.message).toBe('JSON 格式非法')
  })
})

describe('认证路由：业务校验错误的文案与类别', () => {
  /**
   * 认证端点的失败分两类，前端按类别分支：
   *
   * - `validation`（400）：账号密码不对、口令不合策略 —— 用户可自助修正；
   * - `authentication`（401）：令牌无效/已注销/未登录 —— 前端跳登录。
   *
   * 混成一类会让「密码输错」也触发跳登录，用户刚填的表单全丢。
   * 业务码（`1002002005` 那类 HTTP 200 + `body.code`）在本包**没有**端点使用，
   * 它的传递链路由 `platform-http` 的 `ROUTE_BUSINESS_CODE` 用例守住。
   */
  test('账号不存在是 validation，不是 authentication', async () => {
    const error = await rejectionOf(call(authRouteApp(service()), '/system/auth/login', {
      method: 'POST',
      raw: JSON.stringify({ username: 'ghost', password: 'secret' }),
      contentType: 'application/json',
      context: ANONYMOUS,
    }))
    expect(error).toMatchObject({
      kind: 'validation',
      status: 400,
      message: '登录失败，账号密码不正确',
    })
  })

  test('缺失账号/密码各报各的文案，且都在口令校验之前', async () => {
    const app = authRouteApp(service())
    for (const [body, message] of [
      [{ password: 'secret' }, '登录账号不能为空'],
      [{ username: 'operator' }, '密码不能为空'],
    ] as const) {
      const error = await rejectionOf(call(app, '/system/auth/login', {
        method: 'POST',
        raw: JSON.stringify(body),
        contentType: 'application/json',
        context: ANONYMOUS,
      }))
      expect({ body, message: error.message }).toEqual({ body, message })
    }
  })

  test('新密码与旧密码相同时报业务校验错', async () => {
    const error = await rejectionOf(call(profileRouteApp(service()), '/system/user/profile/update-password', {
      method: 'PUT',
      raw: JSON.stringify({ oldPassword: 'same', newPassword: 'same' }),
      contentType: 'application/json',
      context: AUTHENTICATED,
    }))
    expect(error).toMatchObject({
      kind: 'validation',
      status: 400,
      message: '新密码不能与当前密码相同',
    })
  })
})
