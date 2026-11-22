import { describe, expect, test } from 'bun:test'
import { defineRouteApp, type RouteApp } from '@zjarlin/platform-http/backend'
import { platformError, type CallContext } from '@zjarlin/platform-http/shared'
import { LegacyHttpApplication } from '../backend/legacy-app.ts'
import { LEGACY_INVALID_TOKEN_MESSAGE, NOT_HANDLED } from '../shared/index.ts'
import type { LegacyRouteModule, SystemRequestContextResolver } from '../shared/index.ts'

const ANONYMOUS: CallContext = {
  principal: null,
  visitTenantId: 2002,
  accessToken: null,
}

const AUTHENTICATED: CallContext = {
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

describe('旧管理端 REST 适配器', () => {
  /**
   * 「公开端点用 `anonymous()`」的契约留在这里，但**测试对象换成了功能包路由**。
   *
   * 上一版测的是 `/system/captcha/config` —— 那条内建端点已经搬进
   * `@zjarlin/system-auth`，内建表里只剩 runtime CRUD（六条全部受保护）。
   * 如果继续照着旧路径断言，这条用例会在适配器删干净的将来「通过但什么也没测」。
   *
   * 现在测的是适配器自己的职责：`RouteApp` 在注册那一行写的
   * `detail: { anonymous: true }` 必须被它读到并据此走 `anonymous()`
   * 而不是 `authenticated()`。端点内容无关 —— 那属于功能包自己的用例。
   */
  /**
   * 适配器对**功能包抛出的平台错误**只做信封映射，不改文案、不改 HTTP 语义。
   *
   * 这条曾经借用 runtime CRUD 的 stub 来触发，现在 runtime CRUD 也是
   * `RouteApp` 了，所以直接用一条会抛 `validation` 的路由 —— 测的是适配器，
   * 不该依赖某个业务包的错误分支。
   *
   * 业务错误：HTTP 200 + body.code 400（JVM 的信封协议，见 `legacy-app.ts` 的
   * `errorResponse` 注释）。改成真实 HTTP 400 会让前端丢掉 `msg`。
   */
  test('功能包抛的平台错误映射成 HTTP 200 + body.code，文案原样', async () => {
    const app = createLegacyApp({
      contexts: new RecordingContexts(),
      modules: [defineRouteApp('/runtime-crud', (router) => router
        .get('/:code/page', () => {
          throw platformError('validation', '分页范围非法')
        }))],
    })

    const response = await app.handleRequest(new Request('http://example.test/admin-api/runtime-crud/orders/page'))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      code: 400,
      data: null,
      msg: '分页范围非法',
    })
  })

  /**
   * 「路由没注册」与「资源查不到」必须是两条不同的结果。
   *
   * JVM 上这两个分支分属两处代码：`StatusPages` 的 `status(NotFound)` 真回
   * HTTP 404 + `请求地址不存在`；而 `NotFoundException`（`请求资源不存在` /
   * `资源不存在`）被 `exception<PlatformException>` 接住，回 **HTTP 200** + body 里的码。
   *
   * 合成一条的代价不是「不够精确」：前端把 404 直接当成「端点没迁」，把 200+404
   * 当成「数据被删了」，两种故障的排查方向完全不同。
   */
  test('没有模块认领的路径是真 HTTP 404 请求地址不存在', async () => {
    const app = createLegacyApp({ contexts: new RecordingContexts() })

    const response = await app.handleRequest(new Request('http://example.test/admin-api/system/dict-data/simple-list'))

    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({
      code: 404,
      data: null,
      msg: '请求地址不存在',
    })
  })

  test('前缀之外与模块回 NOT_HANDLED 都归为路由未注册', async () => {
    const unhandled: LegacyRouteModule = {
      routeKey: '/system/dict-data',
      // 声明了却不认领：`handle` 回 `NOT_HANDLED` 必须仍然落到 404，
      // 而不是被当成「命中但没数据」。
      routes: [{ method: 'GET', path: '/system/dict-data/simple-list' }],
      async handle() {
        return NOT_HANDLED
      },
    }
    const app = createLegacyApp({ contexts: new RecordingContexts(), modules: [unhandled] })

    for (const url of [
      // 模块存在但不认这条子路径（连 `routes` 里都没有）
      'http://example.test/admin-api/system/dict-data/create',
      // 连 API_PREFIX 都不对
      'http://example.test/nope',
    ]) {
      const response = await app.handleRequest(new Request(url))
      expect(response.status).toBe(404)
      expect(await response.json()).toEqual({ code: 404, data: null, msg: '请求地址不存在' })
    }
  })

  test('业务 notFound 走 HTTP 200：文案与路由未注册不同', async () => {
    const app = createLegacyApp({
      contexts: new RecordingContexts(),
      modules: [{
        routeKey: '/system/dict-data',
        routes: [{ method: 'GET', path: '/system/dict-data/get' }],
        async handle() {
          throw platformError('notFound', '资源不存在')
        },
      }],
    })

    const response = await app.handleRequest(new Request('http://example.test/admin-api/system/dict-data/get'))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ code: 404, data: null, msg: '资源不存在' })
  })
})

describe('路由匹配 → 鉴权 → 405 三段次序', () => {
  test('命中受保护路由却没有主体时是 401，且用的是 JVM 那句话', async () => {
    const contexts = new RecordingContexts()
    // 之前这里是缺陷：`authenticated()` 在无令牌时不抛错、返回「无主体」上下文，
    // 于是 `/system/dept` 这类读端点对匿名请求全放行，客户端自带 `visit-tenant-id`
    // 就能读到整张表。现在适配器在调用 `handle` **之前**就把没有主体的请求挡掉。
    contexts.signedIn = false
    const userModule = countingModule()
    const app = createLegacyApp({ contexts, modules: [userModule.module] })

    const response = await app.handleRequest(new Request('http://example.test/admin-api/system/dept/list'))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      code: 401,
      data: null,
      msg: LEGACY_INVALID_TOKEN_MESSAGE,
    })
    expect(LEGACY_INVALID_TOKEN_MESSAGE).toBe('未登录或令牌已失效')
    // 关键断言：业务模块一次都没被调到。否则「先读库再判鉴权」会在数据量大的
    // 端点上留下一条可供未登录请求消耗资源的路径，而且 `?status=abc` 会先报 400。
    expect(userModule.misses).toBe(0)
  })

  test('路径存在但方法不对是 HTTP 405 空体，不是 404', async () => {
    const contexts = new RecordingContexts()
    const app = createLegacyApp({ contexts, modules: [countingModule().module] })

    const response = await app.handleRequest(new Request('http://example.test/admin-api/system/dept/create'))

    // Ktor 的 405 由引擎产生、不进 `StatusPages`：没有信封、没有 `content-type`。
    expect(response.status).toBe(405)
    expect(await response.text()).toBe('')
    expect(response.headers.get('content-type')).toBeNull()
    // 405 发生在鉴权之前（Ktor 的路由树先选叶子、选不到才 405）。
    expect(contexts.authenticatedCalls).toBe(0)
  })

  test('动态路径的方法不匹配是 404：叶子根本不存在', async () => {
    // 用一条**动态**的 `RouteApp`：声明里带 `:code` 段，`DELETE` 时叶子不存在。
    // 判据仍是适配器的 `matchRoute`（`spec.path.includes(':')`），与具体模块无关。
    const app = createLegacyApp({
      contexts: new RecordingContexts(),
      modules: [defineRouteApp('/runtime-crud', (router) => router
        .get('/:code/page', () => ({})))],
    })

    // 静态路径的 `GET /create` 是 405，但 `/runtime-crud/orders/page` 的 method
    // 选择器挂在叶子上，`DELETE` 时叶子不存在 → Ktor 落回 404。
    const response = await app.handleRequest(new Request(
      'http://example.test/admin-api/runtime-crud/orders/page',
      { method: 'DELETE' },
    ))

    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ code: 404, data: null, msg: '请求地址不存在' })
  })

  test('HEAD 由 GET 派生，命中同一条路由', async () => {
    const contexts = new RecordingContexts()
    const app = createLegacyApp({ contexts, modules: [countingModule().module] })

    const response = await app.handleRequest(new Request(
      'http://example.test/admin-api/system/dept/list',
      { method: 'HEAD' },
    ))

    // Ktor 的 `AutoHeadResponse` 让 HEAD 走 GET 的处理器、但丢掉 body。
    expect(response.status).toBe(200)
    expect(contexts.authenticatedCalls).toBe(1)
  })

  test('租户头校验发生在路由之前：未知路径也先报租户头错误', async () => {
    const contexts = new RecordingContexts()
    contexts.validate = () => {
      throw platformError('validation', '请求头 tenant-id 必须是整数')
    }
    const app = createLegacyApp({ contexts })

    const response = await app.handleRequest(new Request('http://example.test/admin-api/nope', {
      headers: { 'tenant-id': 'abc' },
    }))

    // 182 实测：`GET /nope` + `tenant-id: abc` 是 `请求头 tenant-id 必须是整数`，
    // 不是 404。Kotlin 的 `TenantContextValidation` 是 `Application.onCall`。
    expect(await response.json()).toEqual({
      code: 400,
      data: null,
      msg: '请求头 tenant-id 必须是整数',
    })
  })

  test('RouteApp 标注 anonymous 的路由走 anonymous()，且不读 Authorization', async () => {
    const contexts = new RecordingContexts()
    // `Bearer garbage` 在真实解析器里会让 `authenticated()` 抛 401；这里用
    // 记录器把它记下来即可 —— 关键在于 `authenticated()` **一次都没被调**。
    const app = createLegacyApp({
      contexts,
      modules: [anonymousRouteApp(), protectedRouteApp()],
    })

    const anonymousResponse = await app.handleRequest(new Request('http://example.test/admin-api/system/public/ping', {
      headers: { authorization: 'Bearer garbage' },
    }))
    expect(await anonymousResponse.json()).toEqual({ code: 0, data: 'pong', msg: '' })
    expect(contexts.anonymousCalls).toBe(1)
    expect(contexts.authenticatedCalls).toBe(0)

    // 对照组：同一个 `new Elysia()` 里**没标** anonymous 的那条必须走 authenticated()。
    // 少了它，这条用例无法排除「适配器一律走 anonymous」这个更糟的实现。
    await app.handleRequest(new Request('http://example.test/admin-api/system/private/ping'))
    expect(contexts.anonymousCalls).toBe(1)
    expect(contexts.authenticatedCalls).toBe(1)
  })
})

describe('路径归一：斜杠与百分号编码', () => {
  /**
   * 四条规则逐条对照 Ktor 的路由匹配，全部来自 182 上对 JVM 的实测。
   *
   * 这些差别在正常输入下一个都看不见 —— 但「前端多拼一个斜杠」和
   * 「agent 把 `%2F` 当成段分隔符」都会打到这里，而它们的错误表现是
   * **静默命中**（回 200 + 数据），比 404 危险得多。
   */
  const cases = [
    // 重复斜杠折叠：`/admin-api//system/dept/list` 与单斜杠同一条路由。
    { path: '//system/dept/list', note: '重复斜杠折叠', missing: false },
    // 末尾斜杠**不**折叠：`/system/dept/list/` 在 JVM 上是 404。
    { path: '/system/dept/list/', note: '末尾斜杠不折叠', missing: true },
    // 逐段解码：`%6c` 是 `l`，解码后命中 `/system/dept/list`。
    { path: '/system/dept/%6cist', note: '段内百分号编码被解码', missing: false },
    // 编码斜杠**不**造段边界：整段是 `dept%2Flist` 这一个 segment，没有任何路由。
    { path: '/system/dept%2Flist', note: '编码斜杠不造段边界', missing: true },
  ] as const

  for (const item of cases) {
    test(`${item.note}：${item.path}`, async () => {
      const contexts = new RecordingContexts()
      const app = createLegacyApp({ contexts, modules: [countingModule().module] })

      const response = await app.handleRequest(new Request(`http://example.test/admin-api${item.path}`))

      if (item.missing) {
        expect(response.status).toBe(404)
        expect(await response.json()).toEqual({ code: 404, data: null, msg: '请求地址不存在' })
        return
      }
      // 命中：`countingModule` 的 `list` 回 `[]`，所以是 200 + 空数组。
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ code: 0, data: [], msg: '' })
    })
  }
})

/**
 * 一个最小的功能包模块：声明两条路由，`handle` 记录被调了几次。
 *
 * `list` 是已实现的读端点（回固定体），`create` **故意**不实现（回
 * `NOT_HANDLED`）—— 与真实模块的形状一致：写侧已注册但没迁。
 */
function countingModule(): { module: LegacyRouteModule; misses: number } {
  const state = { misses: 0 }
  const module: LegacyRouteModule = {
    routeKey: '/system/dept',
    routes: [
      { method: 'GET', path: '/system/dept/list' },
      { method: 'POST', path: '/system/dept/create' },
    ],
    async handle({ request, path }) {
      state.misses += 1
      if (request.method === 'GET' && path === '/system/dept/list') {
        return []
      }
      return NOT_HANDLED
    },
  }
  return {
    module,
    get misses() {
      return state.misses
    },
  }
}

class RecordingContexts implements SystemRequestContextResolver {
  validateCalls = 0
  anonymousCalls = 0
  authenticatedCalls = 0
  /** 设成 `false` 时 `authenticated()` 返回「没有主体」的上下文，模拟缺令牌。 */
  signedIn = true

  validate(): void {
    this.validateCalls += 1
  }

  anonymous(): CallContext {
    this.anonymousCalls += 1
    return ANONYMOUS
  }

  async authenticated(): Promise<CallContext> {
    this.authenticatedCalls += 1
    return this.signedIn ? AUTHENTICATED : ANONYMOUS
  }
}

/**
 * 一条标注了匿名的 `new Elysia()` 路由（`routeKey: /system/public`）。
 *
 * 用真 `defineRouteApp` 而不是手写 `LegacyRouteModule`：这条用例要证明的正是
 * 「`detail.anonymous` → `RouteSpec.anonymous` → 适配器走 `anonymous()`」这条链路，
 * 手写模块会绕过它、让整条链路上游缺失也照样绿。
 */
function anonymousRouteApp(): RouteApp {
  return defineRouteApp('/system/public', (app) =>
    app.get('/ping', () => 'pong', { detail: { anonymous: true } }))
}

/** 对照组的受保护路由：同一个工厂、**没有** anonymous 标注。 */
function protectedRouteApp(): RouteApp {
  return defineRouteApp('/system/private', (app) => app.get('/ping', () => 'pong'))
}

function createLegacyApp(options: {
  readonly contexts: SystemRequestContextResolver
  readonly modules?: readonly (LegacyRouteModule | RouteApp)[]
}): LegacyHttpApplication {
  return new LegacyHttpApplication({
    apiPrefix: '/admin-api',
    contexts: options.contexts,
    ...(options.modules === undefined ? {} : { modules: options.modules }),
  })
}
