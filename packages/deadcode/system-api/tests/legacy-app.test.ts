import { describe, expect, test } from 'bun:test'
import { defineHttpPlugin, type HttpPlugin } from '@zjarlin/platform-http/backend'
import { platformError, rawResponse, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { LegacyHttpApplication } from './legacy-app.ts'
import { LEGACY_INVALID_TOKEN_MESSAGE, NOT_HANDLED } from '../shared/index.ts'
import type { LegacyRouteModule, LegacyRouteRequest, SystemRequestContextResolver } from '../shared/index.ts'

const ANONYMOUS: HttpContext = {
  principal: null,
  visitTenantId: "2002",
  accessToken: null,
}

const AUTHENTICATED: HttpContext = {
  principal: {
    userId: 7,
    userType: 1,
    tenantId: "2002",
    permissions: ['orders:read'],
    roles: ['operator'],
  },
  visitTenantId: "2002",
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
   * 现在测的是适配器自己的职责：`HttpPlugin` 在注册那一行写的
   * `detail: { anonymous: true }` 必须被它读到并据此走 `anonymous()`
   * 而不是 `authenticated()`。端点内容无关 —— 那属于功能包自己的用例。
   */
  /**
   * 适配器对**功能包抛出的平台错误**只做信封映射，不改文案、不改 HTTP 语义。
   *
   * 这条曾经借用 runtime CRUD 的 stub 来触发，现在 runtime CRUD 也是
   * `HttpPlugin` 了，所以直接用一条会抛 `validation` 的路由 —— 测的是适配器，
   * 不该依赖某个业务包的错误分支。
   *
   * 业务错误：HTTP 200 + body.code 400（JVM 的信封协议，见 `legacy-app.ts` 的
   * `errorResponse` 注释）。改成真实 HTTP 400 会让前端丢掉 `msg`。
   */
  test('功能包抛的平台错误映射成 HTTP 200 + body.code，文案原样', async () => {
    const app = createLegacyApp({
      contexts: new RecordingContexts(),
      modules: [defineHttpPlugin('/runtime-crud', (router) => router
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
    // 用一条**动态**的 `HttpPlugin`：声明里带 `:code` 段，`DELETE` 时叶子不存在。
    // 判据仍是适配器的 `matchRoute`（`spec.path.includes(':')`），与具体模块无关。
    const app = createLegacyApp({
      contexts: new RecordingContexts(),
      modules: [defineHttpPlugin('/runtime-crud', (router) => router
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

  /**
   * `HEAD` 的 `content-length`：**必须等于 `GET` 的正文长度**。
   *
   * 这条用例钉住的是适配器那三处 `new Response(null, …)`。
   *
   * ## 为什么会错，错成什么样
   *
   * Ktor 的 `AutoHeadResponse` 跑一遍 `GET` 的处理器、把正文丢掉，但**长度留着**——
   * 客户端靠它判断资源大小（`HttpURLConnection` 的 `getContentLength`、Go
   * `http.Client` 的 `ContentLength`、浏览器的预检都读它）。
   *
   * 本仓丢掉正文的方式是造一个 `body: null` 的 `Response`。问题在于运行时**不会**
   * 把上一个响应的长度带过来：实测（`Bun.serve` + 裸 socket 看线上字节）
   * `body: null` 一律发 `Content-Length: 0`。于是修前：
   *
   * | 请求 | JVM | 本仓（修前） |
   * | --- | --- | --- |
   * | `GET  /system/dept/list` | `6165` | `6165` |
   * | `HEAD /system/dept/list` | `6165` | `0` |
   *
   * ## 为什么断言在适配器这一层，而修法在生产者那一层
   *
   * 适配器**不该**自己去量长度：它拿到的 `Response` 可能挂着无限流（两条 SSE），
   * 对着它 `arrayBuffer()` 会永久挂住 —— 而流式端点恰恰是「本来就没有长度」的
   * 那一类（JVM 的 `HEAD` 也给 `0`）。判「这个体能不能先量」在适配器里只能靠猜。
   *
   * 所以三处 `new Response(null, …)` **保持不动**（它们照抄生产者的 `headers`），
   * 责任落在生产者：`jsonResponse()` / 文本 `rawResponse` 分支 / Excel 字节响应
   * 各自写自己的 `content-length`。这条用例守的就是「照抄之后仍然等于 GET 的长度」。
   */
  test('HEAD 的 content-length 等于 GET 的正文长度（不是 0）', async () => {
    const contexts = new RecordingContexts()
    const app = createLegacyApp({ contexts, modules: [countingModule().module] })

    const get = await app.handleRequest(new Request('http://example.test/admin-api/system/dept/list'))
    const getText = await get.text()
    const head = await app.handleRequest(new Request(
      'http://example.test/admin-api/system/dept/list',
      { method: 'HEAD' },
    ))

    expect(head.status).toBe(200)
    // 正文仍然是空的（这是 HEAD 的定义），但长度照带。
    expect(await head.text()).toBe('')
    expect(head.headers.get('content-length')).toBe(String(Buffer.byteLength(getText, 'utf8')))
  })

  test('HEAD 的中文正文按**字节**算长度，不是码元数', async () => {
    const contexts = new RecordingContexts()
    // `countingModule` 回 `[]`，中文要靠一条读端点回值 —— 直接用 HttpPlugin 造一条。
    const app = createLegacyApp({
      contexts,
      modules: [defineHttpPlugin('/system/dept', (router) => router.get('/list', () => '配电柜'))],
    })

    const get = await app.handleRequest(new Request('http://example.test/admin-api/system/dept/list'))
    const text = await get.text()
    // 信封里 `"配电柜"` 三个汉字 = 9 字节，`length` 只数 3。
    expect(text.length).toBeLessThan(Buffer.byteLength(text, 'utf8'))
    const head = await app.handleRequest(new Request(
      'http://example.test/admin-api/system/dept/list',
      { method: 'HEAD' },
    ))
    expect(head.headers.get('content-length')).toBe(String(Buffer.byteLength(text, 'utf8')))
  })

  test('404 信封的 HEAD 也带真实长度（不是 0）', async () => {
    const contexts = new RecordingContexts()
    const app = createLegacyApp({ contexts })

    const get = await app.handleRequest(new Request('http://example.test/admin-api/nope'))
    const text = await get.text()
    const head = await app.handleRequest(new Request('http://example.test/admin-api/nope', { method: 'HEAD' }))

    // 182 实测：`HEAD /nope` 是 `404` + `Content-Length: 54`（与 GET 同长）。
    expect(head.status).toBe(404)
    expect(await head.text()).toBe('')
    expect(head.headers.get('content-length')).toBe(String(Buffer.byteLength(text, 'utf8')))
  })

  test('405 空体的 HEAD 长度是 0（这条不能「顺手」补成非零）', async () => {
    const contexts = new RecordingContexts()
    const app = createLegacyApp({ contexts, modules: [countingModule().module] })

    // 182 实测：`HEAD /system/dept/create` 是 `405` + `Content-Length: 0`，没有信封。
    const head = await app.handleRequest(new Request(
      'http://example.test/admin-api/system/dept/create',
      { method: 'HEAD' },
    ))

    expect(head.status).toBe(405)
    expect(head.headers.get('content-length')).toBe('0')
  })

  /**
   * `HEAD` 丢掉流式响应体时**必须 cancel 那条流**。
   *
   * ## 这条为什么必须单独测
   *
   * 两条 SSE 端点（`/infra/file/upload-progress/stream` 与装配的事件流）的正文是
   * `ReadableStream` + `setInterval`。丢掉体而不 `cancel()`，那个定时器会一直跑：
   * 实测（`/tmp/pg.ts`，复刻本适配器的 HEAD 分支）一次 `HEAD` 之后 200 ms 内
   * 回调了 9 次、`cancel` 计数为 `0`。
   *
   * 失败方式是**静默的**：响应从头到尾都正确，`content-type` 与状态码都对，
   * 只是进程里多了一个永不停止的定时器。它不打日志、不返回错误，只会让「某个
   * 客户端做了一次字段探测」变成「服务端永久占一个定时器 + 一直查库」——
   * 而 `HEAD` 恰恰是探测会用的方法。
   *
   * 真 `Bun.serve` 下这条泄漏**看不见**：运行时在写出响应之后自己把体丢掉了。
   * 所以这段断言只能落在进程内 —— 桌面壳、CLI、契约夹具都是那条通道。
   */
  test('HEAD 丢掉流式正文时必须 cancel（否则定时器永久泄漏）', async () => {
    const state = { started: 0, cancelled: 0 }
    const streamingModule = defineHttpPlugin('/system/stream', (router) =>
      router.get('/events', () => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            state.started += 1
            // 无限流：不 cancel 就永远不结束。
            controller.enqueue(new TextEncoder().encode('id: 1\ndata: {}\n\n'))
          },
          cancel() {
            state.cancelled += 1
          },
        })
        return new Response(stream, {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        })
      }, { detail: { rawResponse: true } }))

    const app = createLegacyApp({ contexts: new RecordingContexts(), modules: [streamingModule] })

    const head = await app.handleRequest(new Request(
      'http://example.test/admin-api/system/stream/events',
      { method: 'HEAD' },
    ))

    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')
    // 生产者跑过一次（HEAD 是「跑 GET 再丢体」，不是「不跑」）。
    expect(state.started).toBe(1)
    // 但那条流必须已经被取消 —— 这一条是修前唯一做不到的。
    expect(state.cancelled).toBe(1)
  })

  /**
   * 文本 `rawResponse`（设备 TD 下载）的 `HEAD` 也带真实长度。
   *
   * 这一支与 `jsonResponse` 那支的区别是**载荷形状**：端点回的是
   * `{ body, contentType }`，由适配器自己 `new Response(raw.body, …)` —— 也就是说
   * 这里的 `Response` 是**适配器造的**，不是生产者造的。所以 `content-length`
   * 必须由这一支自己补（`jsonResponse` 的补法覆盖不到它）。
   *
   * 修前它没补：`HEAD /iot/device/assembly/description?id=<id>` 的
   * `Transfer-Encoding`/长度信息全无，而这条端点的正文是一份 Thing Description，
   * 客户端靠长度判「下载完了没有」。
   */
  test('文本 rawResponse 的 HEAD 带真实长度（TD 下载那一支）', async () => {
    const contexts = new RecordingContexts()
    const document = JSON.stringify({ id: 'urn:iot:device:1', title: '配电柜', properties: {} })
    const app = createLegacyApp({
      contexts,
      modules: [defineHttpPlugin('/iot/device', (router) => router.get(
        '/assembly/description',
        // `rawResponse` 走的是「正文 + content-type」那条通道，不套信封。
        //
        // **不要加 `detail.rawResponse: true`**：那是另一个开关（「响应原样交回」，
        // 给文件字节与 SSE 用），加了它 `HttpPlugin` 会把 `Response` 直接交出去、
        // 适配器就看不到 `RAW_RESPONSE_MARK` 了。真实端点也没加 —— 见
        // `iot-assembly` 的 `assembly-controller.ts` 里 `/assembly/description`。
        () => rawResponse(document, 'application/td+json; charset=utf-8'),
      ))],
    })

    const get = await app.handleRequest(new Request(
      'http://example.test/admin-api/iot/device/assembly/description',
    ))
    const getText = await get.text()
    expect(getText).toBe(document)
    const head = await app.handleRequest(new Request(
      'http://example.test/admin-api/iot/device/assembly/description',
      { method: 'HEAD' },
    ))

    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')
    // `content-type` 保留（TD 必须是 `application/td+json`），长度是**字节**数。
    expect(head.headers.get('content-type')).toBe('application/td+json; charset=utf-8')
    expect(head.headers.get('content-length')).toBe(String(Buffer.byteLength(getText, 'utf8')))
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

  test('HttpPlugin 标注 anonymous 的路由走 anonymous()，且不读 Authorization', async () => {
    const contexts = new RecordingContexts()
    // `Bearer garbage` 在真实解析器里会让 `authenticated()` 抛 401；这里用
    // 记录器把它记下来即可 —— 关键在于 `authenticated()` **一次都没被调**。
    const app = createLegacyApp({
      contexts,
      modules: [anonymousHttpPlugin(), protectedHttpPlugin()],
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

  anonymous(): HttpContext {
    this.anonymousCalls += 1
    return ANONYMOUS
  }

  async authenticated(): Promise<HttpContext> {
    this.authenticatedCalls += 1
    return this.signedIn ? AUTHENTICATED : ANONYMOUS
  }
}

/**
 * 一条标注了匿名的 `new Elysia()` 路由（`routeKey: /system/public`）。
 *
 * 用真 `defineHttpPlugin` 而不是手写 `LegacyRouteModule`：这条用例要证明的正是
 * 「`detail.anonymous` → `RouteSpec.anonymous` → 适配器走 `anonymous()`」这条链路，
 * 手写模块会绕过它、让整条链路上游缺失也照样绿。
 */
function anonymousHttpPlugin(): HttpPlugin {
  return defineHttpPlugin('/system/public', (app) =>
    app.get('/ping', () => 'pong', { detail: { anonymous: true } }))
}

/** 对照组的受保护路由：同一个工厂、**没有** anonymous 标注。 */
function protectedHttpPlugin(): HttpPlugin {
  return defineHttpPlugin('/system/private', (app) => app.get('/ping', () => 'pong'))
}

function createLegacyApp(options: {
  readonly contexts: SystemRequestContextResolver
  readonly modules?: readonly (LegacyRouteModule | HttpPlugin)[]
}): LegacyHttpApplication {
  return new LegacyHttpApplication({
    apiPrefix: '/admin-api',
    contexts: options.contexts,
    ...(options.modules === undefined ? {} : { modules: options.modules }),
  })
}

/**
 * Ktor 在**路由解析层**先解一遍百分号编码 —— 路径段与查询串各一条通道。
 *
 * ## 为什么这组用例必须有（而不是「已有用例顺便覆盖」）
 *
 * 这两条判据在迁移后**完全缺失**，而且缺失得毫无声响：
 *
 * | 请求 | JVM（`:48099`/`:48098`/`:48095` 三个实例一致） | 修前 TS |
 * | --- | --- | --- |
 * | `GET /system/dept/list?x=%zz` | `code 400 请求体缺失、格式错误或 Content-Type 不受支持` | `code 0` + 数据 |
 * | `GET /runtime-crud/anything%zz`（路径不存在） | 同一条 400 | HTTP 404 `请求地址不存在` |
 * | `GET /system/dept/list?x=%zz`（无令牌） | 同一条 400 | `code 401 未登录…` |
 *
 * 也就是说：一个打错的 query 在 TS 上会被**静默忽略**，用户看到的是「筛选没生效」
 * 而不是「你拼错了」。而路径段里的坏转义更糟 —— 它把「这条端点存不存在」的
 * 探测结论整个反了过来（JVM 一律 400，与路径存不存在无关）。
 *
 * ## 期望值全是真 JVM 跑出来的
 *
 * 三个 JVM 实例（`:48099` 对拍镜像、`:48098`、`:48095`）逐条一致；
 * 解码器的语义（含替换字符个数）与 `io.ktor.http.CodecsKt` 逐字节对拍过
 * **20 万条**（见 `platform-http/tests/url-codec.test.ts` 的文件头）。
 */
describe('百分号编码在路由解析层解不开 → 400（不是 404 / 401 / 静默忽略）', () => {
  const BAD_SHAPE = '请求体缺失、格式错误或 Content-Type 不受支持'

  /** 建一条会命中 `/system/dept/list` 的模块，并记下它被调用了几次。 */
  function deptModule(): { module: LegacyRouteModule; calls: () => number } {
    let calls = 0
    return {
      module: {
        routeKey: '/system/dept',
        routes: [
          { method: 'GET', path: '/system/dept/list' },
          { method: 'POST', path: '/system/dept/create' },
        ],
        async handle({ path }) {
          calls += 1
          return path === '/system/dept/list' ? [] : NOT_HANDLED
        },
      },
      calls: () => calls,
    }
  }

  test('路径段解不开 → 400，且**先于**前缀判定（`/nope%zz` 也是 400 不是 404）', async () => {
    const { module, calls } = deptModule()
    const app = createLegacyApp({ contexts: new RecordingContexts(), modules: [module] })
    for (const url of [
      // 命中路径上带坏转义
      'http://example.test/admin-api/system/dept/list%zz',
      'http://example.test/admin-api/system/dept/%zz/metadata',
      'http://example.test/admin-api/runtime-crud/%2/metadata',
      'http://example.test/admin-api/runtime-crud/%GG/metadata',
      'http://example.test/admin-api/runtime-crud/%/metadata',
      'http://example.test/admin-api/runtime-crud/%%32/metadata',
      // 路径**根本不存在**，但转义先坏 —— JVM 上仍是同一条 400
      'http://example.test/admin-api/nonexistent%zz',
      // 连 `/admin-api` 前缀都没有
      'http://example.test/nope%zz',
      'http://example.test/%zz',
    ]) {
      const response = await app.handleRequest(new Request(url))
      expect({ url, status: response.status, body: await response.json() }).toEqual({
        url,
        status: 200,
        body: { code: 400, data: null, msg: BAD_SHAPE },
      })
    }
    // 一条都没进处理器：这条判据在「路由匹配之后、分发之前」
    expect(calls()).toBe(0)
  })

  test('查询串解不开 → 400，且**先于**鉴权（无令牌也是 400 不是 401）', async () => {
    const contexts = new RecordingContexts()
    contexts.signedIn = false
    const { module, calls } = deptModule()
    const app = createLegacyApp({ contexts, modules: [module] })

    // 无令牌 + 坏 query：JVM 是 400，不是 401。合成 401 会让外部靠状态差
    // 把「端点存在」与「我拼错了 query」分开 —— 而旧协议对两者回答一样。
    const response = await app.handleRequest(new Request('http://example.test/admin-api/system/dept/list?x=%zz'))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ code: 400, data: null, msg: BAD_SHAPE })
    expect(contexts.authenticatedCalls).toBe(0)
    expect(calls()).toBe(0)
  })

  test('查询串解不开 → 400，且**后于**路由匹配（路径不存在时仍是 404）', async () => {
    const { module } = deptModule()
    const app = createLegacyApp({ contexts: new RecordingContexts(), modules: [module] })

    // 路径不存在 + 坏 query：JVM 是 404 信封，不是 400 —— `RoutingResolveContext`
    // 先判「有没有这条路由」，命中叶子之后才去读 `call.request.queryParameters`。
    for (const url of [
      'http://example.test/admin-api/nonexistent?x=%zz',
      'http://example.test/admin-api/system/dept/nope?x=%zz',
    ]) {
      const response = await app.handleRequest(new Request(url))
      expect({ url, status: response.status, body: await response.json() }).toEqual({
        url,
        status: 404,
        body: { code: 404, data: null, msg: '请求地址不存在' },
      })
    }
  })

  test('方法不对（静态 405）+ 坏 query 仍是 405 空体（query 没被解）', async () => {
    const { module } = deptModule()
    const app = createLegacyApp({ contexts: new RecordingContexts(), modules: [module] })

    const response = await app.handleRequest(new Request('http://example.test/admin-api/system/dept/create?x=%zz'))

    expect(response.status).toBe(405)
    expect(await response.text()).toBe('')
  })

  test('好 query 里那些「看着像坏但 Ktor 接受」的形状（不误杀）', async () => {
    const { module, calls } = deptModule()
    const app = createLegacyApp({ contexts: new RecordingContexts(), modules: [module] })

    // `%25zz`（二次编码）、`%E0%A4`（截断 UTF-8）、`a+b`、空 pair、空键 —— 全部合法
    for (const search of ['?x=%25zz', '?x=%E0%A4', '?x=a+b', '?&&', '?=', '?=x', '?', '']) {
      const response = await app.handleRequest(new Request(`http://example.test/admin-api/system/dept/list${search}`))
      expect({ search, status: response.status }).toEqual({ search, status: 200 })
      expect(await response.json()).toEqual({ code: 0, data: [], msg: '' })
    }
    expect(calls()).toBe(8)
  })

  test('Ktor 查询通道：键不解 `+`、值解 `+`；`%25` 一次解码；坏 UTF-8 是替换字符', async () => {
    // 这条只能用**手写模块**测：`HttpPlugin` 的处理器拿到的是 Elysia 自己解析的
    // `query`（普通对象，且 `+` 在键上也解成空格），与 `call.request.queryParameters`
    // 的语义不同 —— 用它断言会把「Elysia 怎么解」当成「Ktor 怎么解」。
    // 适配器解出来的那份在 `LegacyRouteRequest.query`，手写模块能原样看到。
    const seen: string[] = []
    const app = createLegacyApp({
      contexts: new RecordingContexts(),
      modules: [{
        routeKey: '/system/probe',
        routes: [{ method: 'GET', path: '/system/probe/echo/:code' }],
        async handle({ path, query }: LegacyRouteRequest) {
          seen.push(JSON.stringify({ path, query: [...query] }))
          return null
        },
      } satisfies LegacyRouteModule],
    })

    for (const search of ['?a+b=1+2', '?x=%25zz', '?x=%E0%A4', '?&&', '?=', '?a', '?x=%C0%80']) {
      await app.handleRequest(new Request(`http://example.test/admin-api/system/probe/echo/x${search}`))
    }

    expect(seen).toEqual([
      // 键里的 `+` 原样（不是空格）、值里的 `+` 是空格 —— 与
      // `PipelineRequestKt.encodeParameters`（mask 15 / 11 两条 `$default`）一致
      JSON.stringify({ path: '/system/probe/echo/x', query: [['a+b', '1 2']] }),
      // `%25` 只解一层：值是字面量 `%zz`，不会二次解码再抛
      JSON.stringify({ path: '/system/probe/echo/x', query: [['x', '%zz']] }),
      // 截断的 UTF-8 不抛错：JDK 的最大子部分规则给**一个** U+FFFD
      // （`TextDecoder` 会给两个，所以不能用它替代，见 `url-codec.ts`）
      JSON.stringify({ path: '/system/probe/echo/x', query: [['x', '\uFFFD']] }),
      // 空 pair / 空键在解完之后才丢：`?&&` 与 `?=` 都不产生条目
      JSON.stringify({ path: '/system/probe/echo/x', query: [] }),
      JSON.stringify({ path: '/system/probe/echo/x', query: [] }),
      // `?a` 与 `?a=` 同义：空串值
      JSON.stringify({ path: '/system/probe/echo/x', query: [['a', '']] }),
      // 非法 UTF-8 同样只替换、不抛
      JSON.stringify({ path: '/system/probe/echo/x', query: [['x', '\uFFFD\uFFFD']] }),
    ])
  })

  test('转发给 HttpPlugin 的路径是「一次解码 + 段内 `/` `%` 转义回去」，查询串原样转发', async () => {
    // 适配器对路径段解一次码（Ktor 在 `RoutingResolveContext` 里做的那次），
    // 然后把段内的 `/` 与 `%` 转义回去再交给 Elysia —— 否则下游再解一次会把
    // `a/b` 当两个段、把 `a%zz` 当坏转义。
    //
    // 查询串反过来：**原样**转发（`rawSearchOf`），不重新序列化。理由见
    // `route-app.ts` 的 `handle`：`toString()` 会把 `+` 变成 `%2B`、
    // 把 U+FFFD 变成 `%EF%BF%BD`，处理器就再也看不到客户端发来的那一串。
    const seen: string[] = []
    const app = createLegacyApp({
      contexts: new RecordingContexts(),
      modules: [defineHttpPlugin('/system/probe', (router) => router
        .get('/echo/:code', ({ request, path }) => {
          seen.push(JSON.stringify({ path, url: request.url }))
          return null
        }))],
    })

    await app.handleRequest(new Request('http://example.test/admin-api/system/probe/echo/a%2Fb'))
    await app.handleRequest(new Request('http://example.test/admin-api/system/probe/echo/%25zz'))
    await app.handleRequest(new Request('http://example.test/admin-api/system/probe/echo/sim%75lator'))
    await app.handleRequest(new Request('http://example.test/admin-api/system/probe/echo/x?a+b=1+2&p=1'))

    expect(seen).toEqual([
      // `%2F` → `/`（一次解码）→ 转义回 `%2F`：段还是**一个**段
      JSON.stringify({ path: '/system/probe/echo/a%2Fb', url: 'http://localhost/system/probe/echo/a%2Fb' }),
      // `%25` → `%` → 转义回 `%25`：下游再解一次得到字面量 `%`，不是坏转义
      JSON.stringify({ path: '/system/probe/echo/%25zz', url: 'http://localhost/system/probe/echo/%25zz' }),
      // `%75` → `u`：普通字符照常解
      JSON.stringify({ path: '/system/probe/echo/simulator', url: 'http://localhost/system/probe/echo/simulator' }),
      // 查询串逐字节原样：`+` 没被改成 `%2B`，重复键顺序也没动
      JSON.stringify({
        path: '/system/probe/echo/x',
        url: 'http://localhost/system/probe/echo/x?a+b=1+2&p=1',
      }),
    ])
  })
})
