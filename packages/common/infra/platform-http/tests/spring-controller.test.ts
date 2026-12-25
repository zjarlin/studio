/**
 * Spring Web 注解驱动路由的端到端用例（bun 1.4.5 / elysia 1.4.32）。
 *
 * 走的是真实链路：`createRoutePlugin` → `installControllers` → `.use()` 宿主 →
 * `handle(Request)`，不 mock Elysia，也不绕过鉴权切面。负例覆盖缺令牌、未知路径、
 * 重复安装、不支持的 HTTP 方法、缺参数时给 `undefined`，以及 `@ResponseStatus` 对
 * 普通返回值与 `Response` 两种出口都生效。
 */
import { describe, expect, test } from 'bun:test'
import { Elysia } from 'elysia'

import type { HttpContext } from '@zjarlin/platform-http-contract/shared'

import {
  Controller,
  DeleteMapping,
  Download,
  DownloadMapping,
  GetMapping,
  PatchMapping,
  PathVariable,
  PostMapping,
  PutMapping,
  Request as RequestDecorator,
  RequestBody,
  RequestFile,
  RequestForm,
  RequestHeader,
  RequestMapping,
  RequestParam,
  ResponseStatus,
  RestController,
  SseMapping,
  UploadMapping,
  WebSocketEvent,
  WebSocketMapping,
  createRoutePlugin,
  file,
  installControllers,
  sseFromStream,
  sseResponse,
  ROUTE_CONTEXT,
  type AnyElysia,
  type FilePayload,
  type InstalledController,
  type MultipartFile,
  type SseEmitter,
} from '../backend/index.ts'

const AUTHORIZED: HttpContext = {
  principal: {
    userId: 7,
    userType: 1,
    tenantId: '0',
    permissions: [],
    roles: [],
  },
  visitTenantId: '0',
}

/**
 * 造一个带路由上下文的 `Request`。`ROUTE_CONTEXT` 符号挂在 `Request` 实例上：
 * 平台适配器读的是它，测试里必须走同一条（不能让请求漏挂，否则鉴权切面会 401）。
 */
function withContext(path: string, context: HttpContext | null = AUTHORIZED, init: RequestInit = {}): Request {
  const request = new Request(`http://localhost${path}`, init)
  if (context !== null) {
    ;(request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] = context
  }
  return request
}

/** 不带上下文的请求：证明鉴权切面按 401 拒绝，而不是被测试夹具悄悄放行。 */
function anonymous(path: string): Request {
  return new Request(`http://localhost${path}`)
}

@Controller('/users')
class UsersController {
  @GetMapping('/list')
  list(@RequestParam('pageNo') pageNo: string, @RequestParam('pageSize') pageSize: string) {
    return { pageNo, pageSize }
  }

  @GetMapping('/{id}')
  get(@PathVariable('id') id: string) {
    return { id }
  }

  @PostMapping('/create')
  create(@RequestBody() body: unknown) {
    return { created: body }
  }

  @PutMapping('/{id}')
  replace(@PathVariable('id') id: string, @RequestBody() body: unknown) {
    return { id, replaced: body }
  }

  @PatchMapping('/{id}')
  patch(@PathVariable('id') id: string, @RequestBody() body: unknown) {
    return { id, patched: body }
  }

  @DeleteMapping('/{id}')
  @ResponseStatus(204)
  remove(@PathVariable('id') id: string) {
    return { removed: id }
  }

  @RequestMapping('/any')
  any() {
    return { any: true }
  }
}

@RestController('/secure')
class SecureController {
  @GetMapping({ path: '/whoami', detail: { summary: '当前登录人', anonymous: false } })
  whoami(@RequestHeader('x-trace-id') traceId: string) {
    return { traceId }
  }

  @GetMapping({ path: '/open', detail: { anonymous: true } })
  open() {
    return { open: true }
  }
}

interface AppUnderTest {
  readonly app: AnyElysia
  readonly installed: readonly InstalledController[]
}

function build(controllers: readonly object[], routePrefix = ''): AppUnderTest {
  let installed: readonly InstalledController[] = []
  const app = createRoutePlugin({ name: 'spring-probe', prefix: '/api' }, (plugin) => {
    installed = installControllers(plugin, controllers, routePrefix)
    return plugin
  })
  return { app, installed }
}

describe('Spring 注解 → Elysia 路由', () => {
  test('五类映射都挂上，且路由表由实现反查', async () => {
    const { app, installed } = build([new UsersController()])
    const host = new Elysia().use(app)
    const endpoints = host.routes.map((route) => `${String(route.method)} ${route.path}`).sort()

    // Spring 的 `{id}` 落成 Elysia 的 `:id`（路由表里是 Elysia 的原样形状）。
    expect(endpoints).toEqual([
      'ALL /api/users/any',
      'DELETE /api/users/:id',
      'GET /api/users/:id',
      'GET /api/users/list',
      'PATCH /api/users/:id',
      'POST /api/users/create',
      'PUT /api/users/:id',
    ])
    expect(installed).toHaveLength(1)
    expect(installed[0]?.controller).toBe('UsersController')
    expect(installed[0]?.endpoints).toHaveLength(7)
  })

  test('查询参数与路径参数按名字取到；缺参数时给 undefined 而不是抛错', async () => {
    const { app } = build([new UsersController()])
    const host = new Elysia().use(app)

    // 属性式扫描：查询串里的键值原样进处理器，路径参数在任意非空 id 上都原样回传。
    for (const pageNo of ['1', '2', '999', '0', '中文']) {
      const page = await host.handle(withContext(`/api/users/list?pageNo=${encodeURIComponent(pageNo)}&pageSize=10`))
      expect(page.status).toBe(200)
      expect(await page.json()).toEqual({ pageNo, pageSize: '10' })
    }
    for (const id of ['42', 'a-b', 'x', '007']) {
      const one = await host.handle(withContext(`/api/users/${id}`))
      expect(one.status).toBe(200)
      expect(await one.json()).toEqual({ id })
    }

    const missing = await host.handle(withContext('/api/users/list'))
    expect(await missing.json()).toEqual({ pageNo: undefined, pageSize: undefined })
  })

  test('请求体是已解析的 JSON；未知路径保留原生 404', async () => {
    const { app } = build([new UsersController()])
    const host = new Elysia().use(app)

    const created = await host.handle(withContext('/api/users/create', AUTHORIZED, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '张三', age: 30 }),
    }))
    expect(created.status).toBe(200)
    expect(await created.json()).toEqual({ created: { name: '张三', age: 30 } })

    const updated = await host.handle(withContext('/api/users/7', AUTHORIZED, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '李四' }),
    }))
    expect(await updated.json()).toEqual({ id: '7', replaced: { name: '李四' } })

    const missing = await host.handle(withContext('/api/users/list/extra'))
    expect(missing.status).toBe(404)
  })

  test('鉴权仍是同一条切面：非匿名路由缺上下文 401，匿名路由放行', async () => {
    const { app } = build([new SecureController()])
    const host = new Elysia().use(app)

    const denied = await host.handle(withContext('/api/secure/whoami', null))
    expect(denied.status).toBe(401)
    expect(await denied.json()).toMatchObject({
      message: '未登录或令牌已失效',
      kind: 'authentication',
    })

    const allowed = await host.handle(withContext('/api/secure/whoami', AUTHORIZED, {
      headers: { 'x-trace-id': 'trace-1' },
    }))
    expect(allowed.status).toBe(200)
    expect(await allowed.json()).toEqual({ traceId: 'trace-1' })

    const open = await host.handle(withContext('/api/secure/open', null))
    expect(open.status).toBe(200)
    expect(await open.json()).toEqual({ open: true })
  })

  test('@ResponseStatus 对普通返回值生效；处理器自己返回 Response 时状态码归它', async () => {
    const { app } = build([new UsersController()])
    const host = new Elysia().use(app)

    const removed = await host.handle(withContext('/api/users/9', AUTHORIZED, { method: 'DELETE' }))
    expect(removed.status).toBe(204)

    @Controller('/raw')
    class RawController {
      @GetMapping('/own')
      @ResponseStatus(201)
      own() {
        return new Response('own', { status: 202 })
      }
    }

    const { app: rawApp } = build([new RawController()])
    const rawHost = new Elysia().use(rawApp)
    const own = await rawHost.handle(withContext('/api/raw/own'))
    expect(own.status).toBe(202)
    expect(await own.text()).toBe('own')
  })

  test('同一实例装两次被跳过，不产生重复端点', () => {
    const controller = new UsersController()
    const { app, installed } = build([controller, controller])
    expect(installed).toHaveLength(1)
    expect(app.routes).toHaveLength(7)
  })

  test('两个不同实例声明同一端点：装机期响亮失败，不让后注册的静默顶掉', () => {
    @Controller('/same')
    class First {
      @GetMapping('/x')
      x() {
        return { owner: 'first' }
      }
    }
    @Controller('/same')
    class Second {
      @GetMapping('/x')
      x() {
        return { owner: 'second' }
      }
    }
    expect(() => build([new First(), new Second()])).toThrow(/同一个端点被两个 Controller 认领：GET \/same\/x/)
    // 负样本：同一前缀但不同方法/路径是合法的（端点判据，不是基址判据）。
    @Controller('/same')
    class Other {
      @PostMapping('/x')
      y() {
        return { owner: 'post' }
      }
    }
    expect(() => build([new First(), new Other()])).not.toThrow()
  })

  test('routePrefix 落在实例前缀之前，处理器看到的查询与路径参数不受影响', async () => {
    const { app, installed } = build([new UsersController()], '/admin-api')
    const host = new Elysia().use(app)
    expect(host.routes.map((route) => `${String(route.method)} ${route.path}`).sort()).toContain(
      'GET /api/admin-api/users/list',
    )
    const response = await host.handle(withContext('/api/admin-api/users/list?pageNo=3&pageSize=20'))
    expect(await response.json()).toEqual({ pageNo: '3', pageSize: '20' })
    expect(installed[0]?.endpoints).toContain('GET /admin-api/users/list')
  })

  test('不支持的 HTTP 方法在装机时立刻失败，不静默丢掉端点', () => {
    @Controller('/bad')
    class BadController {
      @RequestMapping({ path: '/x', method: 'BREW' })
      x() {
        return null
      }
    }
    expect(() => build([new BadController()])).toThrow(/不支持的 HTTP 方法 BREW|不支持/)
  })

  test('@RequestMapping({ method }) 展开成多条同路径映射', () => {
    @Controller('/multi')
    class MultiController {
      @RequestMapping({ path: '/item', method: ['GET', 'POST'] })
      handle() {
        return { ok: true }
      }
    }
    const { app } = build([new MultiController()])
    const host = new Elysia().use(app)
    expect(host.routes.map((route) => `${String(route.method)} ${route.path}`).sort()).toEqual([
      'GET /api/multi/item',
      'POST /api/multi/item',
    ])
  })

  test('WebSocket 端点：@WebSocketMapping 注册成 WS 路由；open/message 回调都能收发', async () => {
    @Controller('/ws')
    class EchoController {
      @WebSocketMapping('/echo')
      message(ws: { send(data: unknown): void }, message: unknown) {
        ws.send(`echo:${String(message)}`)
      }

      @WebSocketEvent('open')
      onConnect(ws: { send(data: unknown): void }) {
        ws.send('welcome')
      }
    }

    const { app, installed } = build([new EchoController()])
    expect(app.routes.map((route) => `${String(route.method)} ${route.path}`)).toEqual(['WS /api/ws/echo'])
    expect(installed[0]?.endpoints).toEqual(['WS /ws/echo'])

    // 负样本：WS 没有走 `createRoutePlugin` 的 HTTP 动词，不会出现在 HTTP 路由里。
    const host = new Elysia().use(app)
    expect(host.routes.map((route) => String(route.method))).toEqual(['WS'])

    // 必须用 `listen()`：`Bun.serve({ fetch })` 拿的是 Elysia 的 fetch，Elysia 会把
    // 连接升级挂到自己的 server 上，外部 serve 的 upgrade 处理器不会被它接管
    // （2026-12-25 实测：`fetch` 方式 WS 握手失败，`listen` 方式正常）。
    host.listen({ port: 0 })
    try {
      const port = host.server?.port
      expect(port).toBeDefined()
      const received: string[] = []
      const socket = new WebSocket(`ws://localhost:${port}/api/ws/echo`)
      const handshake = Promise.withResolvers<undefined>()
      socket.onopen = () => socket.send('hi')
      socket.onmessage = (event) => {
        received.push(String(event.data))
        if (received.includes('echo:hi')) {
          socket.close()
          handshake.resolve(undefined)
        }
      }
      socket.onerror = () => handshake.reject(new Error('WebSocket 连接失败'))
      await handshake.promise
      expect(received).toContain('welcome')
      expect(received).toContain('echo:hi')
    } finally {
      host.stop(true)
    }
  })

  test('宿主路由实例缺某个 verb 方法时立刻抛错，不假装注册成功', () => {
    @Controller('/need-verb')
    class NeedDeleteController {
      @DeleteMapping('/x')
      x() {
        return null
      }
    }
    const onlyGet = { get: () => undefined, routes: [] } as unknown as AnyElysia
    expect(() => installControllers(onlyGet, [new NeedDeleteController()])).toThrow(/不支持 DELETE/)
  })

  test('没有 @Controller 映射的类被跳过，不注册空前缀', () => {
    class Plain {}
    const { app, installed } = build([new Plain()])
    expect(installed).toEqual([])
    expect(app.routes).toEqual([])
  })
})

describe('继承 BaseController', () => {
  class BaseController<T> {
    @GetMapping('/page')
    page(@RequestParam('pageNo') pageNo: string, @RequestParam('pageSize') pageSize: string) {
      return { pageNo, pageSize }
    }

    @GetMapping('/{id}')
    get(@PathVariable('id') id: string) {
      return { id }
    }

    @PostMapping('/save')
    save(@RequestBody() body: T) {
      return { saved: body }
    }
  }

  @Controller('/user')
  class UserController extends BaseController<{ name: string }> {
    @GetMapping('/extra')
    extra() {
      return { extra: true }
    }
  }

  test('基类路由进入子类：前缀、路径、参数绑定都按子类生效', async () => {
    const { app, installed } = build([new UserController()])
    const host = new Elysia().use(app)
    expect(host.routes.map((route) => `${String(route.method)} ${route.path}`).sort()).toEqual([
      'GET /api/user/:id',
      'GET /api/user/extra',
      'GET /api/user/page',
      'POST /api/user/save',
    ])
    expect(installed[0]?.endpoints.slice().sort()).toEqual([
      'GET /user/:id',
      'GET /user/extra',
      'GET /user/page',
      'POST /user/save',
    ])

    const page = await host.handle(withContext('/api/user/page?pageNo=2&pageSize=10'))
    expect(await page.json()).toEqual({ pageNo: '2', pageSize: '10' })
    const byId = await host.handle(withContext('/api/user/77'))
    expect(await byId.json()).toEqual({ id: '77' })
  })

  test('子类重写基类方法：只注册子类那条，不报「同一个端点被两个 Controller 认领」', async () => {
    // 子类重写的签名与基类兼容（同一个返回值形状），所以这里复用基类那组参数并多带一个标记字段。
    @Controller('/override')
    class OverrideController extends BaseController<string> {
      @GetMapping('/page')
      override page(@RequestParam('pageNo') pageNo: string, @RequestParam('pageSize') pageSize: string) {
        return { pageNo, pageSize, overridden: true }
      }
    }
    const { app } = build([new OverrideController()])
    const host = new Elysia().use(app)
    const routes = host.routes.map((route) => `${String(route.method)} ${route.path}`).sort()
    expect(routes.filter((route) => route.endsWith('/page'))).toEqual(['GET /api/override/page'])
    expect(routes).toEqual(['GET /api/override/:id', 'GET /api/override/page', 'POST /api/override/save'])

    const response = await host.handle(withContext('/api/override/page?pageNo=5&pageSize=10'))
    expect(await response.json()).toEqual({ pageNo: '5', pageSize: '10', overridden: true })
  })

  test('@Controller 标在基类上：子类只扩展方法也继承同一个前缀', async () => {
    @Controller('/shared')
    class SharedBase {
      @GetMapping('/ping')
      ping() {
        return { pong: true }
      }
    }
    class SharedChild extends SharedBase {
      @GetMapping('/pong')
      pong() {
        return { ping: true }
      }
    }
    const { app, installed } = build([new SharedChild()])
    const host = new Elysia().use(app)
    // `installed.prefix` 是「装到宿主后的完整前缀」，含 `createRoutePlugin` 的 `/api`
    // 与继承来的 `/shared`；是否真的继承了基类前缀，看路由与挂载前缀两处。
    expect(installed[0]?.prefix).toBe('/api/shared')
    expect(host.routes.map((route) => `${String(route.method)} ${route.path}`).sort()).toEqual([
      'GET /api/shared/ping',
      'GET /api/shared/pong',
    ])
    const response = await host.handle(withContext('/api/shared/ping'))
    expect(await response.json()).toEqual({ pong: true })
  })

  test('没有 @Controller 的裸基类不会被当成控制器；三层继承一路拼上', () => {
    class Root {
      @GetMapping('/root')
      root() {
        return { root: true }
      }
    }
    class Middle extends Root {
      @GetMapping('/middle')
      middle() {
        return { middle: true }
      }
    }
    @Controller('/deep')
    class Leaf extends Middle {
      @GetMapping('/leaf')
      leaf() {
        return { leaf: true }
      }
    }
    const { app } = build([new Leaf()])
    expect(app.routes.map((route) => `${String(route.method)} ${route.path}`).sort()).toEqual([
      'GET /api/deep/leaf',
      'GET /api/deep/middle',
      'GET /api/deep/root',
    ])
  })
})

describe('SSE', () => {
  @Controller('/stream')
  class StreamController {
    @SseMapping('/events')
    events(@RequestParam('topic') topic: string, @RequestDecorator() request: Request) {
      return sseFromStream(request, (async function* () {
        yield { event: 'changed', data: { topic } }
      })())
    }

    @SseMapping('/manual')
    manual(@RequestParam('topic') topic: string, @RequestDecorator() request: Request) {
      return sseResponse(request, (emitter: SseEmitter) => {
        emitter.send('ready', { topic })
        emitter.close()
      })
    }
  }

  test('@SseMapping 返回 text/event-stream；事件帧按 event/data 写出；断开的老路走不到', async () => {
    const { app, installed } = build([new StreamController()])
    const host = new Elysia().use(app)
    expect(host.routes.map((route) => `${String(route.method)} ${route.path}`).sort()).toEqual([
      'GET /api/stream/events',
      'GET /api/stream/manual',
    ])
    expect(installed[0]?.endpoints).toContain('GET /stream/events')

    const response = await host.handle(withContext('/api/stream/events?topic=alarms'))
    expect(response.headers.get('content-type')).toStartWith('text/event-stream')
    expect(await response.text()).toBe('event: changed\ndata: {"topic":"alarms"}\n\n')

    const manual = await host.handle(withContext('/api/stream/manual?topic=alarms'))
    expect(manual.headers.get('content-type')).toStartWith('text/event-stream')
    expect(await manual.text()).toBe('event: ready\ndata: {"topic":"alarms"}\n\n')
  })

  test('SSE 端点仍受鉴权切面约束（detail.anonymous 未打开时缺上下文 401）', async () => {
    const { app } = build([new StreamController()])
    const host = new Elysia().use(app)
    const denied = await host.handle(withContext('/api/stream/events', null))
    expect(denied.status).toBe(401)
  })
})

describe('导入导出', () => {
  @Controller('/files')
  class FilesController {
    @UploadMapping('/import')
    import(@RequestFile('file') upload: MultipartFile | undefined, @RequestForm('updateSupport') flag: string | undefined) {
      if (upload === undefined) {
        return platformErrorResponse('缺少文件')
      }
      return { name: upload.originalFilename, size: upload.size, flag, header: upload.text() }
    }

    @DownloadMapping('/export')
    export(): FilePayload {
      return filePayload('id,name\n1,张三\n', '用户列表.csv', 'text/csv; charset=utf-8')
    }

    @GetMapping('/xlsx')
    @Download()
    xlsx() {
      return filePayload(new Uint8Array([80, 75, 3, 4]), '报表.xlsx')
    }

    @GetMapping('/blob')
    @Download()
    blob() {
      // 返回 Response 时不再次包：`@Download` 只包装 FilePayload。
      return new Response('raw', { status: 201 })
    }
  }

  test('@DownloadMapping 与 @Download：FilePayload 变成带 Content-Disposition 的响应', async () => {
    const { app } = build([new FilesController()])
    const host = new Elysia().use(app)

    const csv = await host.handle(withContext('/api/files/export'))
    expect(csv.status).toBe(200)
    expect(csv.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    expect(csv.headers.get('content-disposition')).toBe(
      "attachment; filename*=UTF-8''%E7%94%A8%E6%88%B7%E5%88%97%E8%A1%A8.csv",
    )
    expect(await csv.text()).toBe('id,name\n1,张三\n')

    const xlsx = await host.handle(withContext('/api/files/xlsx'))
    expect(xlsx.headers.get('content-type')).toBe('application/octet-stream')
    expect(xlsx.headers.get('content-length')).toBe('4')
    expect(new Uint8Array(await xlsx.arrayBuffer())).toEqual(new Uint8Array([80, 75, 3, 4]))

    const raw = await host.handle(withContext('/api/files/blob'))
    expect(raw.status).toBe(201)
    expect(await raw.text()).toBe('raw')
  })

  test('@UploadMapping：multipart 文件与文本字段到达处理器；缺文件仍能按 undefined 判分支', async () => {
    const { app } = build([new FilesController()])
    const host = new Elysia().use(app)

    const form = new FormData()
    form.append('file', new File(['a,b\n1,2\n'], 'data.csv', { type: 'text/csv' }))
    form.append('updateSupport', 'true')
    const uploaded = await host.handle(withContext('/api/files/import', AUTHORIZED, { method: 'POST', body: form }))
    expect(uploaded.status).toBe(200)
    expect(await uploaded.json()).toEqual({
      name: 'data.csv',
      size: 8,
      flag: 'true',
      header: 'a,b\n1,2\n',
    })

    const empty = new FormData()
    empty.append('updateSupport', 'false')
    const missing = await host.handle(withContext('/api/files/import', AUTHORIZED, { method: 'POST', body: empty }))
    // 处理器侧判 `undefined` 后自行抛平台错误（不预判）；这里只断言请求到达了处理器。
    expect(missing.status).toBe(400)
  })
})

function filePayload(body: Uint8Array | string, fileName: string, contentType?: string): FilePayload {
  return file(body, fileName, contentType)
}

function platformErrorResponse(message: string): never {
  throw Object.assign(new Error(message), { kind: 'validation', status: 400 })
}
