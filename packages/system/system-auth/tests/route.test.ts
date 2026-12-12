import { describe, expect, test } from 'bun:test'
import { NOT_HANDLED, ROUTE_BUSINESS_CODE, type HttpPlugin } from '@zjarlin/platform-http/backend'
import { businessError } from '@zjarlin/system-api/backend'
import { isPlatformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  authHttpPlugin,
  captchaHttpPlugin,
  FixtureAuthRepository,
  profileHttpPlugin,
} from '../backend/index.ts'
import { AuthenticationServiceImpl } from '../backend/service.ts'
import type {
  AuthConfig,
  AuthSmsApi,
  AuthUser,
  LoginResponse,
  PasswordHasher,
  PasswordVerifier,
  RegistrationApi,
  RegistrationCommand,
} from '../backend/types.ts'

/**
 * 认证端点的路由层用例。
 *
 * 这些断言原本写在 `@zjarlin/system-api` 的 `tests/legacy-app.test.ts` 里，测的是
 * **适配器**替认证端点做路由。认证搬进本包的 `route.ts`（`defineHttpPlugin` →
 * `new Elysia()`）之后，同一批断言必须跟着搬 —— 否则「`detail.anonymous` 真的
 * 生效」「受保护端点真的 401」这两件事在新位置无人守。
 *
 * 直接 `HttpPlugin.handle` 而不经过适配器：适配器只负责信封与分发，它的匿名判定
 * 已经有自己的用例；这里要证明的是**本包注册的路由**在被正确上下文调用时行为对。
 * 所以 `context` 由用例显式给出 —— 这正是 `HttpPluginRequest.context` 的设计意图。
 */

const CONFIG: AuthConfig = {
  JWT_SECRET: 'test-secret-key-for-route-tests',
  JWT_ISSUER: 'zjarlin-test',
  JWT_AUDIENCE: 'zjarlin-test-audience',
  JWT_ACCESS_TOKEN_SECONDS: 600,
  JWT_REFRESH_TOKEN_SECONDS: 1200,
  DEFAULT_TENANT_ID: '2002',
}

const USER: AuthUser = {
  userId: 7,
  username: 'operator',
  // 假摘要：口令端口由用例注入，不碰 `Bun.password`（不是所有宿主都有它，
  // 而本包的后端半边也会被测试与前端构建图加载 —— 见 `backend/password.ts`）。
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

/**
 * 短信认证面的**记录实现**（照 `system-foundation` 的 `FoundationApi` 那一套）。
 *
 * 路由层要证明的只有一件事：`body.mobile` / `body.scene` / `body.code` /
 * `body.password` 与**客户端地址**是不是原样、按位交给了服务。判据（格式、次序、
 * 落库、回滚）全在 `tests/auth-sms.test.ts` 的真库上证明 —— 那两件事分开之后，
 * 改 SQL 不必跟着改这里的期望值。
 *
 * 返回 `true` / 一枚假令牌而不是 `undefined`：Handler 的返回值就是响应体，
 * 打桩回 `undefined` 会让「路由真的把结果交回去了吗」这条断言变成空断言。
 */
function recordingSms() {
  const calls: {
    sendCode: { mobile: unknown; scene: unknown; createIp: string }[]
    login: { mobile: unknown; code: unknown; usedIp: string }[]
    resetPassword: { mobile: unknown; code: unknown; password: unknown; usedIp: string }[]
  } = { sendCode: [], login: [], resetPassword: [] }

  const api: AuthSmsApi = {
    async sendCode(mobile: unknown, scene: unknown, createIp: string): Promise<boolean> {
      calls.sendCode.push({ mobile, scene, createIp })
      return true
    },
    async login(mobile: unknown, code: unknown, usedIp: string): Promise<LoginResponse> {
      calls.login.push({ mobile, code, usedIp })
      return { userId: 9, accessToken: 'sms-access', refreshToken: 'sms-refresh', expiresTime: 1_800_000_000_000 }
    },
    async resetPassword(
      mobile: unknown,
      code: unknown,
      password: unknown,
      usedIp: string,
    ): Promise<boolean> {
      calls.resetPassword.push({ mobile, code, password, usedIp })
      return true
    },
  }
  return { calls, api }
}

/** 一份共享的记录实现：多数用例只关心「命中了吗」，不关心调用次数。 */
const SMS = recordingSms()

/**
 * `/system/auth` 的路由表。
 *
 * 第二参恒为打桩 —— `AuthController` 那条真实路径在
 * `tests/controllers.test.ts`（`routeKey` 与 `routeApp` 的接线）与宿主契约用例里。
 */
function authApp(auth: AuthenticationServiceImpl = service()): HttpPlugin {
  return authHttpPlugin(auth, SMS.api)
}

const ANONYMOUS: HttpContext = { principal: null, visitTenantId: '2002', accessToken: null }

const AUTHENTICATED: HttpContext = {
  principal: {
    userId: 7,
    userType: 1,
    tenantId: '2002',
    permissions: ['orders:read'],
    roles: ['operator'],
  },
  visitTenantId: '2002',
  accessToken: 'access-token',
}

/** 调一条路由。`raw` 是**未解析**的请求体原文，判据由处理器自己复刻。 */
async function call(
  app: HttpPlugin,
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

/**
 * 十一条端点在接口库里的分栏名。
 *
 * 与 `backend/route.ts` 的 `DOC_TAG` **逐字**相同。这里抄一份而不是 import 那个
 * 常量：那个常量没有 export（`route.ts` 只导出三个 `*HttpPlugin` 工厂），而为了让
 * 用例少写一个字符串去 export 一个实现细节，等于把「文档元数据」变成公开 API。
 * 抄错的后果由下面三条 `toEqual` 挡住 —— 它们逐字断言整张表。
 */
const DOC_TAG = '认证'

describe('认证路由：匿名标注来自注册那一行', () => {
  /**
   * 三张路由表**逐字**断言（含 `summary` / `tags`）。
   *
   * 文档字段与 `anonymous` 挤在同一个 `detail` 槽里，是这里最容易写错的一处：
   * Elysia 的 `detail` 是单槽，写两份对象字面量时后者整个替换前者。所以
   * 「匿名没了」和「标题没了」是同一个错误的两种长相，而前者会让登录页直接 401。
   * 逐字断言整张表是唯一能把这两件事一起钉住的写法。
   */
  test('login / refresh-token 标了 anonymous，其余端点没有', () => {
    const auth = service()
    expect(authApp(auth).routes).toEqual([
      {
        method: 'POST',
        path: '/system/auth/login',
        anonymous: true,
        summary: '账号密码登录',
        tags: [DOC_TAG],
      },
      {
        method: 'POST',
        path: '/system/auth/refresh-token',
        anonymous: true,
        summary: '刷新访问令牌',
        tags: [DOC_TAG],
      },
      { method: 'POST', path: '/system/auth/logout', summary: '登出并撤销令牌', tags: [DOC_TAG] },
      {
        method: 'GET',
        path: '/system/auth/get-permission-info',
        summary: '读取当前用户权限信息',
        tags: [DOC_TAG],
      },
      // 短信三条：匿名标注来自注册那一行，且**必须**有 —— JVM 快照里它们的
      // POST 匿名都是 `200|400`（不是 401），少了标注会变成 401。
      {
        method: 'POST',
        path: '/system/auth/send-sms-code',
        anonymous: true,
        summary: '发送短信验证码',
        tags: [DOC_TAG],
      },
      {
        method: 'POST',
        path: '/system/auth/sms-login',
        anonymous: true,
        summary: '短信验证码登录',
        tags: [DOC_TAG],
      },
      {
        method: 'POST',
        path: '/system/auth/reset-password',
        anonymous: true,
        summary: '按短信验证码重置密码',
        tags: [DOC_TAG],
      },
    ])
    // 个人中心三条**不是** `system-user` 包的 `/system/user` 那一族：它们属于
    // 认证包（`UserProfileController`），所以分栏也是「认证」——
    // 让「我要改密码」的人在两个分栏里各找一遍是这一条要避免的事。
    expect(profileHttpPlugin(auth).routes).toEqual([
      {
        method: 'GET',
        path: '/system/user/profile/get',
        summary: '读取个人资料',
        tags: [DOC_TAG],
      },
      {
        method: 'PUT',
        path: '/system/user/profile/update',
        summary: '修改个人资料',
        tags: [DOC_TAG],
      },
      {
        method: 'PUT',
        path: '/system/user/profile/update-password',
        summary: '修改个人密码',
        tags: [DOC_TAG],
      },
    ])
    expect(captchaHttpPlugin().routes).toEqual([
      {
        method: 'GET',
        path: '/system/captcha/config',
        anonymous: true,
        summary: '读取验证码配置',
        tags: [DOC_TAG],
      },
    ])
  })

  /**
   * `/system/captcha/{get,check}` 在 JVM 上**根本不存在**（四种方法全 404），
   * 所以这里必须一条都不注册。用 `reserved` 补进去会让它们变成 405（路径存在、
   * 方法不对），与 JVM 分叉 —— 判据见 `backend/route.ts` 的注释。
   */
  test('captcha 只注册 config：get / check 交回 NOT_HANDLED', async () => {
    const app = captchaHttpPlugin()
    for (const path of ['/system/captcha/get', '/system/captcha/check']) {
      expect({ path, result: await call(app, path) }).toEqual({ path, result: NOT_HANDLED })
    }
    expect(await call(app, '/system/captcha/config')).toEqual({ enabled: false, type: 'blockPuzzle' })
  })
})

describe('认证路由：匿名可登录，受保护端点要主体', () => {
  test('匿名上下文能调 login，并返回令牌', async () => {
    const result = await call(authApp(), '/system/auth/login', {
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
    const error = await rejectionOf(call(authApp(), '/system/auth/get-permission-info', {
      context: ANONYMOUS,
    }))
    expect(error).toMatchObject({ kind: 'authentication', status: 401, message: '未登录或令牌已失效' })
  })

  test('已登录上下文能读权限快照与个人资料', async () => {
    const auth = service()
    const permission = await call(authApp(auth), '/system/auth/get-permission-info', {
      context: AUTHENTICATED,
    }) as { user: { id: number }; permissions: string[] }
    expect(permission.user.id).toBe(7)
    expect(permission.permissions).toEqual(['orders:read'])

    const profile = await call(profileHttpPlugin(auth), '/system/user/profile/get', {
      context: AUTHENTICATED,
    }) as { id: number; nickname: string }
    expect(profile).toMatchObject({ id: 7, nickname: '操作员' })
  })

  test('refresh-token 走查询参数，缺失时报「刷新令牌不能为空」', async () => {
    const app = authApp()
    const error = await rejectionOf(call(app, '/system/auth/refresh-token', {
      method: 'POST',
      context: ANONYMOUS,
    }))
    expect(error).toMatchObject({ kind: 'validation', status: 400, message: '刷新令牌不能为空' })
  })

  test('注销读上下文里的访问令牌，不接受请求体传入', async () => {
    const result = await call(authApp(), '/system/auth/logout', {
      method: 'POST',
      context: { ...AUTHENTICATED, accessToken: null },
    })
    // 无令牌注销是幂等的（Kotlin 同）：返回 true，不是错误。
    expect(result).toBe(true)
  })
})

describe('认证路由：请求体判据是 call.receive<T>() 那一套（严格通道）', () => {
  /**
   * 十一条端点**全部**走 `receiveJsonBody`（`request.json()` 那一套）。
   *
   * 修前这里断言的是**反面** —— `login` / `profile/*` 接在 `receiveObjectBody`
   * （旧宿主 `jsonObjectBody()`）上，用例还把「空体报 JSON 格式非法」「`text/plain`
   * 也照样解析」写成了期望值。实测（`:48099`，`authch.py`：5 种 `Content-Type` ×
   * 7 种体 × 3 条端点）**整个方向是反的**：
   *
   * ```
   * login  ct=application/json raw='{}'                 → 400 登录账号不能为空
   * login  ct=application/json raw='null' / '[]' / ...  → 400 请求体缺失、格式错误或 Content-Type 不受支持
   * login  ct=text/plain       raw='{"username":"a"…}'  → 400 请求体缺失、格式错误或 Content-Type 不受支持
   * login  ct=(不带)            raw='{"username":"a"…}'  → 400 请求体缺失、格式错误或 Content-Type 不受支持
   * ```
   *
   * 也就是**只有**「头正好是 `application/json` 且体是一个对象」才进业务判据；
   * 其余一切（含空体、`null`、容器、坏 JSON、头不对）都是 `PlatformWeb.kt` 那句
   * 固定文案。修前 `text/plain` + 合法体在 TS 上回 `400 登录账号不能为空` ——
   * 把「通道不对」说成了「你没填账号」，前端按文案分支的地方会误判。
   *
   * 这组用例的价值在于把「换成另一条通道」变成红灯：文案一旦从固定那句变成
   * `JSON 格式非法` / `请求必须是 JSON 对象` / 业务文案，就说明接错了函数。
   */
  const SHAPE = '请求体缺失、格式错误或 Content-Type 不受支持'

  test('头正好 application/json + 对象体 → 进业务判据', async () => {
    const error = await rejectionOf(call(authApp(), '/system/auth/login', {
      method: 'POST',
      raw: '{}',
      contentType: 'application/json',
      context: ANONYMOUS,
    }))
    expect(error.message).toBe('登录账号不能为空')
  })

  test('空体是那句固定文案，不是 JSON 格式非法、也不是业务文案', async () => {
    for (const raw of ['', '   ', '\n\t']) {
      const error = await rejectionOf(call(authApp(), '/system/auth/login', {
        method: 'POST',
        raw,
        contentType: 'application/json',
        context: ANONYMOUS,
      }))
      expect({ raw, message: error.message }).toEqual({ raw, message: SHAPE })
    }
    // 连体都不带
    const error = await rejectionOf(call(authApp(), '/system/auth/login', {
      method: 'POST',
      contentType: 'application/json',
      context: ANONYMOUS,
    }))
    expect(error.message).toBe(SHAPE)
  })

  test('头不对一律拒；参数段与大小写容忍，+json 后缀不容忍', async () => {
    const app = authApp()
    const body = JSON.stringify({ username: 'operator', password: 'wrong-password' })
    // 拒的一档。
    for (const contentType of ['text/plain', 'application/vnd.api+json', 'text/json', '']) {
      const error = await rejectionOf(call(app, '/system/auth/login', {
        method: 'POST',
        raw: body,
        contentType,
        context: ANONYMOUS,
      }))
      expect({ contentType, message: error.message }).toEqual({ contentType, message: SHAPE })
    }
    // 容忍的一档（媒体类型正好是 `application/json`，参数段与大小写无关）：
    // 错误文案来自**业务层**，不是那句固定文案 —— 这正是「通道对、判据对」的证据。
    for (const contentType of [
      'application/json;charset=utf-8',
      'application/json; charset=UTF-8',
      'APPLICATION/JSON',
    ]) {
      const error = await rejectionOf(call(app, '/system/auth/login', {
        method: 'POST',
        raw: body,
        contentType,
        context: ANONYMOUS,
      }))
      expect({ contentType, message: error.message }).toEqual({
        contentType,
        message: '登录失败，账号密码不正确',
      })
    }
  })

  test('字面量 null / 容器 / 坏 JSON 都归到那句固定文案', async () => {
    const app = authApp()
    for (const raw of ['null', '[]', '123', '"str"', 'true', '{"username":', '{oops', '{"a":1} trailing']) {
      const error = await rejectionOf(call(app, '/system/auth/login', {
        method: 'POST',
        raw,
        contentType: 'application/json',
        context: ANONYMOUS,
      }))
      expect({ raw, message: error.message }).toEqual({ raw, message: SHAPE })
    }
  })

  test('profile/update 也是同一条严格通道：text/plain 被拒', async () => {
    const error = await rejectionOf(call(profileHttpPlugin(service()), '/system/user/profile/update', {
      method: 'PUT',
      raw: JSON.stringify({ nickname: '操作员' }),
      contentType: 'text/plain',
      context: AUTHENTICATED,
    }))
    expect(error.message).toBe(SHAPE)
  })
})

describe('认证路由：三条短信端点把原文与地址原样转交', () => {
  /**
   * `call()` 不传 `clientIp`，这里给它加一条入口：地址是**监听器给的套接字对端**，
   * 只能由 `HttpPlugin.handle({ …clientIp })` 这条通道进来（handler 的入参里没有
   * 这个字段，见 `backend/route.ts` 的注释）。
   */
  async function callWithIp(
    app: HttpPlugin,
    path: string,
    body: string,
    init: { contentType?: string; clientIp?: string | null } = {},
  ): Promise<unknown> {
    const headers: Record<string, string> = {}
    if (init.contentType !== undefined) headers['content-type'] = init.contentType
    const request = new Request(`http://localhost/admin-api${path}`, {
      method: 'POST',
      headers,
      body,
    })
    return await app.handle({
      request,
      path,
      query: new URL(request.url).searchParams,
      context: ANONYMOUS,
      ...(init.clientIp === undefined ? {} : { clientIp: init.clientIp }),
    })
  }

  test('send-sms-code：mobile / scene 原样交服务，clientIp 从套接字对端来', async () => {
    const sms = recordingSms()
    const app = authHttpPlugin(service(), sms.api)
    const result = await callWithIp(
      app,
      '/system/auth/send-sms-code',
      JSON.stringify({ mobile: '13900000001', scene: 22 }),
      { contentType: 'application/json', clientIp: '172.16.1.7' },
    )
    expect(result).toBe(true)
    // `scene` 保持**数字**原样：类型宽容度（`21.0` 截断、`"abc"` 是 400）由
    // Service 里那条 `legacyBodyInt` 负责，路由层提前 `Number()` 会把它变成 400。
    expect(sms.calls.sendCode).toEqual([
      { mobile: '13900000001', scene: 22, createIp: '172.16.1.7' },
    ])
  })

  test('sms-login：mobile / code 交服务；拿不到地址时写空串而不是跳过', async () => {
    const sms = recordingSms()
    const app = authHttpPlugin(service(), sms.api)
    const result = await callWithIp(
      app,
      '/system/auth/sms-login',
      JSON.stringify({ mobile: '13900000001', code: '123456' }),
      { contentType: 'application/json' },
    )
    expect(result).toMatchObject({ accessToken: 'sms-access', userId: 9 })
    // 空串而不是 `null` / 缺键：`system_sms_code.used_ip` 允许 NULL，
    // 但 `create_ip` 是 NOT NULL —— 两条端点共用同一套取值口径才不会有第三种写法。
    expect(sms.calls.login).toEqual([
      { mobile: '13900000001', code: '123456', usedIp: '' },
    ])
  })

  test('reset-password：mobile / code / password 三个参数都在，次序不能换', async () => {
    const sms = recordingSms()
    const app = authHttpPlugin(service(), sms.api)
    const result = await callWithIp(
      app,
      '/system/auth/reset-password',
      JSON.stringify({ mobile: '13900000001', code: '123456', password: 'newpass' }),
      { contentType: 'application/json', clientIp: '10.0.0.2' },
    )
    expect(result).toBe(true)
    expect(sms.calls.resetPassword).toEqual([
      { mobile: '13900000001', code: '123456', password: 'newpass', usedIp: '10.0.0.2' },
    ])
  })

  test('三条端点的请求体走 receiveJsonBody：缺 Content-Type 时是那句固定文案', async () => {
    const sms = recordingSms()
    const app = authHttpPlugin(service(), sms.api)
    const body = JSON.stringify({ mobile: '13900000001', scene: 22, code: '1', password: 'abcd' })
    for (const path of [
      '/system/auth/send-sms-code',
      '/system/auth/sms-login',
      '/system/auth/reset-password',
    ]) {
      // 不带 `Content-Type`：JVM 的 `call.receive<T>()` 直接 400（`p1.py` 实测）。
      // 若这里退回 `receiveObjectBody`（`request.json()` 那条通道），同一个请求
      // 会变成 200 —— 文案变了，前端按文案分支，所以必须逐条钉住。
      const error = await rejectionOf(callWithIp(app, path, body).then((value) => {
        if (value !== NOT_HANDLED) throw value
        return value
      }))
      expect({ path, message: error.message }).toEqual({
        path,
        message: '请求体缺失、格式错误或 Content-Type 不受支持',
      })
    }
    // 一条都没进 Service：形状判在路由层，业务层不该看到半成品。
    expect(sms.calls).toEqual({ sendCode: [], login: [], resetPassword: [] })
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
    const error = await rejectionOf(call(authApp(), '/system/auth/login', {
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
    const app = authApp()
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
    const error = await rejectionOf(call(profileHttpPlugin(service()), '/system/user/profile/update-password', {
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

/**
 * 注册端口的**记录实现**。
 *
 * 路由层要证明的只有「四个字段原样、匿名可调、结果原样返回」；事务、开关、
 * 唯一性与落库在 `system-user/tests/user-registration.test.ts` 的真库上证明 ——
 * 两件事分开之后，改 SQL 不必跟着改这里的期望值。
 */
function recordingRegistration() {
  const calls: RegistrationCommand[] = []
  const api: RegistrationApi = {
    async register(command) {
      calls.push(command)
      return { userId: '42', userType: 2, tenantId: null }
    },
  }
  return { calls, api }
}

describe('认证路由：用户注册（可选端口）', () => {
  test('有 provider 时注册 POST /system/auth/register，且匿名', () => {
    const { api } = recordingRegistration()
    const routes = authHttpPlugin(service(), SMS.api, api).routes
    expect(routes.filter((route) => route.path === '/system/auth/register')).toEqual([
      {
        method: 'POST',
        path: '/system/auth/register',
        anonymous: true,
        summary: '用户注册',
        tags: [DOC_TAG],
      },
    ])
  })

  test('没有 provider 时完全不注册这条路径（不是注册一条永远 404 的路）', async () => {
    const app = authApp()
    expect(app.routes.some((route) => route.path === '/system/auth/register')).toBe(false)
    // 连 GET 也是 NOT_HANDLED：JVM 上这条路径不存在，四方法全 404。
    expect(await call(app, '/system/auth/register', { method: 'POST' })).toBe(NOT_HANDLED)
    expect(await call(app, '/system/auth/register')).toBe(NOT_HANDLED)
  })

  test('四个字段原样交给 provider，响应是签好的令牌对', async () => {
    const recording = recordingRegistration()
    const app = authHttpPlugin(service(), SMS.api, recording.api)
    const result = await call(app, '/system/auth/register', {
      method: 'POST',
      raw: JSON.stringify({
        username: 'user2026',
        nickname: '新用户',
        password: 'secret',
        mobile: '13800138000',
        // 第五个字段 JVM 只用于验证码校验，当前没有校验器；它不应出现在命令里。
        captchaVerification: '',
      }),
      contentType: 'application/json',
      context: ANONYMOUS,
    }) as LoginResponse

    expect(recording.calls).toEqual([{
      username: 'user2026',
      nickname: '新用户',
      password: 'secret',
      mobile: '13800138000',
    }])
    expect(result.userId).toBe(42)
    expect(result.accessToken.length).toBeGreaterThan(0)
    expect(result.refreshToken).not.toBe(result.accessToken)
    expect(result.expiresTime).toBeGreaterThan(0)
  })

  test('签出来的令牌属于注册用户：空租户也能验签', async () => {
    const recording = recordingRegistration()
    const auth = service()
    const app = authHttpPlugin(auth, SMS.api, recording.api)
    const result = await call(app, '/system/auth/register', {
      method: 'POST',
      raw: JSON.stringify({ username: 'user2026', nickname: 'n', password: 'secret', mobile: '' }),
      contentType: 'application/json',
      context: ANONYMOUS,
    }) as LoginResponse

    const claims = await auth.tokens.verifyAccess(result.accessToken)
    expect(claims.principal).toEqual({
      userId: 42,
      userType: 2,
      tenantId: null,
      permissions: [],
      roles: [],
    })
  })

  test('注册编号超出安全整数时拒绝签发，不静默舍入到别的用户', async () => {
    const api: RegistrationApi = {
      async register() {
        return { userId: '9007199254740992', userType: 2, tenantId: null }
      },
    }
    let caught: unknown
    try {
      await call(authHttpPlugin(service(), SMS.api, api), '/system/auth/register', {
        method: 'POST',
        raw: JSON.stringify({ username: 'user2026', nickname: 'n', password: 'secret', mobile: '' }),
        contentType: 'application/json',
        context: ANONYMOUS,
      })
    } catch (error) {
      caught = error
    }
    expect((caught as { message?: string } | undefined)?.message)
      .toBe('注册用户编号超出安全整数范围')
  })

  test('注册失败的业务码错误原样冒泡，不被改写成 500', async () => {
    const api: RegistrationApi = {
      async register() {
        throw businessError(1002003011, '注册功能已关闭')
      },
    }
    let caught: unknown
    try {
      await call(authHttpPlugin(service(), SMS.api, api), '/system/auth/register', {
        method: 'POST',
        raw: JSON.stringify({ username: 'user2026', nickname: 'n', password: 'secret', mobile: '' }),
        contentType: 'application/json',
        context: ANONYMOUS,
      })
    } catch (error) {
      caught = error
    }
    // 跨 Elysia 边界时业务码错误按 `ROUTE_BUSINESS_CODE` 符号重建（`instanceof`
    // 已失效），适配器再按它渲染 200 信封。这里断言的是符号上的码与文案。
    expect(businessCodeOf(caught)).toBe(1002003011)
    expect((caught as { message: string }).message).toBe('注册功能已关闭')
  })
})

/** 跨 Elysia 边界后的业务码（符号承载，`instanceof` 已失效）。 */
function businessCodeOf(error: unknown): number | undefined {
  return (error as Record<symbol, number | undefined> | undefined)?.[ROUTE_BUSINESS_CODE]
}
