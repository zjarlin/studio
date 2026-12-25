/**
 * Runtime 编程式路由的端到端用例（bun 1.4.5 / elysia 1.4.32）。
 *
 * 与 `spring-controller.test.ts` 是同一套装配（`createRoutePlugin` → 宿主 `Elysia`
 * → `handle(Request)`），只是路由不经过类与注解：`defineRuntimeRoutes(app)`
 * 直接链式注册。负例：缺上下文 401、未注册路径 404、静态段优先于动态段、
 * 未知 verb 立刻抛、上传的非 multipart 请求不崩、下载的 `FilePayload` 被包装。
 */
import { describe, expect, test } from 'bun:test'
import { Elysia } from 'elysia'

import type { HttpContext } from '@zjarlin/platform-http-contract/shared'

import {
  createRoutePlugin,
  defineRuntimeRoutes,
  file,
  objectBodyOf,
  routeSpecsOf,
  ROUTE_CONTEXT,
  type AnyElysia,
  type RouteHandlerContext,
  type RuntimeRoutes,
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

function withContext(path: string, init: RequestInit = {}, context: HttpContext | null = AUTHORIZED): Request {
  const request = new Request(`http://localhost${path}`, init)
  if (context !== null) {
    ;(request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] = context
  }
  return request
}

interface RuntimeUnderTest {
  readonly app: AnyElysia
  readonly host: AnyElysia
}

function build(prefix: string, register: (routes: RuntimeRoutes) => void): RuntimeUnderTest {
  const app = createRoutePlugin({ name: `runtime-probe-${prefix.replaceAll('/', '-')}`, prefix }, (plugin) => {
    const routes = defineRuntimeRoutes(plugin)
    register(routes)
    return plugin
  })
  return { app, host: new Elysia().use(app) }
}

describe('runtime-crud 形态（六条资源端点）', () => {
  interface Call {
    readonly op: string
    readonly args: readonly unknown[]
  }

  function crudRoutes(calls: Call[]): (routes: RuntimeRoutes) => void {
    return (routes) => {
      routes
        .get('/resources', () => {
          calls.push({ op: 'resources', args: [] })
          return [{ code: 'orders' }]
        }, { summary: '查询已登记的运行期资源清单', tags: ['运行期 CRUD'] })
        .get('/tables', () => {
          calls.push({ op: 'tables', args: [] })
          return []
        }, { summary: '查询可登记为运行期资源的表', tags: ['运行期 CRUD'] })
        .get('/registration/draft', ({ query }) => {
          calls.push({ op: 'draft', args: [query['table']] })
          return { table: query['table'] }
        }, { summary: '按表结构生成资源登记草案', tags: ['运行期 CRUD'] })
        .get('/:code/metadata', ({ params }) => {
          calls.push({ op: 'metadata', args: [params['code']] })
          return { code: params['code'] }
        }, { summary: '查询资源描述符（列定义与主键）', tags: ['运行期 CRUD'] })
        .get('/:code/page', ({ params, query }) => {
          calls.push({ op: 'page', args: [params['code'], query] })
          return { list: [], total: 0 }
        }, { summary: '分页查询资源记录', tags: ['运行期 CRUD'] })
        .post('/:code/create', ({ params, rawBody }) => {
          calls.push({ op: 'create', args: [params['code'], rawBody] })
          return { created: params['code'] }
        }, { summary: '新建资源记录', tags: ['运行期 CRUD'] })
        .put('/:code/update', ({ params, rawBody }) => {
          calls.push({ op: 'update', args: [params['code'], rawBody] })
          return { updated: params['code'] }
        }, { summary: '更新资源记录', tags: ['运行期 CRUD'] })
        .delete('/:code/delete', ({ params, query }) => {
          calls.push({ op: 'delete', args: [params['code'], query['id']] })
          return { removed: params['code'] }
        }, { summary: '删除资源记录', tags: ['运行期 CRUD'] })
    }
  }

  test('六条 + 两条登记入口都在 routeSpecsOf 里，路径与摘要可反查', () => {
    const calls: Call[] = []
    const { app } = build('/runtime-crud', crudRoutes(calls))
    const specs = routeSpecsOf(app).map((spec) => `${spec.method} ${spec.path}`)
    expect(specs).toEqual([
      'GET /runtime-crud/resources',
      'GET /runtime-crud/tables',
      'GET /runtime-crud/registration/draft',
      'GET /runtime-crud/:code/metadata',
      'GET /runtime-crud/:code/page',
      'POST /runtime-crud/:code/create',
      'PUT /runtime-crud/:code/update',
      'DELETE /runtime-crud/:code/delete',
    ])
    const metadata = routeSpecsOf(app).find((spec) => spec.path === '/runtime-crud/:code/metadata')
    expect(metadata?.summary).toBe('查询资源描述符（列定义与主键）')
    expect(metadata?.tags).toEqual(['运行期 CRUD'])
  })

  test('静态段优先于动态段：GET /runtime-crud/tables 命中清单而不是「code=tables」', async () => {
    const calls: Call[] = []
    const { host } = build('/runtime-crud', crudRoutes(calls))
    const tables = await host.handle(withContext('/runtime-crud/tables'))
    expect(tables.status).toBe(200)
    expect(await tables.json()).toEqual([])
    expect(calls).toEqual([{ op: 'tables', args: [] }])

    const metadata = await host.handle(withContext('/runtime-crud/orders/metadata'))
    expect(await metadata.json()).toEqual({ code: 'orders' })
    expect(calls[calls.length - 1]).toEqual({ op: 'metadata', args: ['orders'] })
  })

  test('六个操作各自把 code 与参数交给处理器；查询串重复键按 Elysia 语义取到', async () => {
    const calls: Call[] = []
    const { host } = build('/runtime-crud', crudRoutes(calls))

    await host.handle(withContext('/runtime-crud/resources'))
    await host.handle(withContext('/runtime-crud/orders/metadata'))
    await host.handle(withContext('/runtime-crud/orders/page?pageNo=2&orderBy=name'))
    await host.handle(withContext('/runtime-crud/orders/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"name":"甲"}',
    }))
    await host.handle(withContext('/runtime-crud/orders/update', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: '{"id":"1","name":"乙"}',
    }))
    await host.handle(withContext('/runtime-crud/orders/delete?id=1', { method: 'DELETE' }))

    expect(calls).toEqual([
      { op: 'resources', args: [] },
      { op: 'metadata', args: ['orders'] },
      { op: 'page', args: ['orders', { pageNo: '2', orderBy: 'name' }] },
      { op: 'create', args: ['orders', '{"name":"甲"}'] },
      { op: 'update', args: ['orders', '{"id":"1","name":"乙"}'] },
      { op: 'delete', args: ['orders', '1'] },
    ])
  })

  test('负例：未注册的路径 404、方法不匹配 404（Elysia 原生，不是 405）、没有上下文 401', async () => {
    const calls: Call[] = []
    const { host } = build('/runtime-crud', crudRoutes(calls))
    expect((await host.handle(withContext('/runtime-crud/orders/nope'))).status).toBe(404)
    // 宿主是裸 Elysia：方法不匹配走的是自己的 404，不是旧适配器的 405。
    // 405 由 `createComposedApp` 那层（旧的 Ktor 语义）或消费方自己判。
    expect((await host.handle(withContext('/runtime-crud/resources', { method: 'POST' }))).status).toBe(404)
    // 缺上下文：鉴权切面按默认拦截 401。
    const denied = await host.handle(withContext('/runtime-crud/resources', {}, null))
    expect(denied.status).toBe(401)
    expect(await denied.json()).toMatchObject({ message: '未登录或令牌已失效', kind: 'authentication' })
    // 同一个路径带上上下文才 200（负对照：401 不是因为路径不对）。
    const allowed = await host.handle(withContext('/runtime-crud/resources'))
    expect(allowed.status).toBe(200)
  })
})

describe('runtime 的 SSE / 上传 / 下载 / WebSocket', () => {
  test('download 形态把 FilePayload 包成带 Content-Disposition 的响应；普通处理器返回 Response 也照旧', async () => {
    const { host } = build('/files', (routes) => {
      routes
        .download('/export', () => file('id,name\n1,张三\n', '用户列表.csv', 'text/csv; charset=utf-8'), { summary: '导出' })
        .download('/blob', () => new Response('raw', { status: 201 }))
        .download('/not-a-file', () => ({ plain: true }))
    })

    const csv = await host.handle(withContext('/files/export'))
    expect(csv.status).toBe(200)
    expect(csv.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    expect(csv.headers.get('content-disposition')).toBe(
      "attachment; filename*=UTF-8''%E7%94%A8%E6%88%B7%E5%88%97%E8%A1%A8.csv",
    )
    expect(await csv.text()).toBe('id,name\n1,张三\n')

    const raw = await host.handle(withContext('/files/blob'))
    expect(raw.status).toBe(201)
    expect(await raw.text()).toBe('raw')

    // 不是 FilePayload 的返回值原样走（不做第二次包装）。
    const plain = await host.handle(withContext('/files/not-a-file'))
    expect(await plain.json()).toEqual({ plain: true })
  })

  test('upload 形态：multipart 的文本字段与文件 part 都能取到；重复文件、非 multipart 不崩', async () => {
    const { host } = build('/files', (routes) => {
      routes.upload('/import', (ctx: RouteHandlerContext) => {
        const files = ctx.files ?? {}
        const filePart = files['file']
        return {
          keys: Object.keys(files).sort(),
          fileName: filePart?.fileName ?? null,
          size: filePart?.size ?? 0,
          text: filePart?.text() ?? '',
          flag: files['updateSupport']?.text() ?? '',
        }
      })
    })

    const form = new FormData()
    form.append('file', new File(['a,b\n1,2\n'], 'data.csv', { type: 'text/csv' }))
    form.append('updateSupport', 'true')
    const uploaded = await host.handle(withContext('/files/import', { method: 'POST', body: form }))
    expect(uploaded.status).toBe(200)
    expect(await uploaded.json()).toEqual({
      keys: ['file', 'updateSupport'],
      fileName: 'data.csv',
      size: 8,
      text: 'a,b\n1,2\n',
      flag: 'true',
    })

    // 非 multipart 的 POST：`ctx.files` 为空对象，处理器照常执行（不抛）。
    const plain = await host.handle(withContext('/files/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"a":1}',
    }))
    expect(plain.status).toBe(200)
    expect(await plain.json()).toEqual({ keys: [], fileName: null, size: 0, text: '', flag: '' })
  })

  test('处理器拿得到 context（流程上下文里的身份），不只是 request/params', async () => {
    const { host } = build('/who', (routes) => {
      routes.get('/me', ({ context }) => {
        const ctx = context as { principal?: { userId?: number } } | undefined
        return { userId: ctx?.principal?.userId ?? null }
      })
    })
    const response = await host.handle(withContext('/who/me'))
    expect(await response.json()).toEqual({ userId: 7 })
  })

  test('objectBodyOf 把 rawBody 文本解成对象；非 JSON 返回 undefined', async () => {
    const { host } = build('/body', (routes) => {
      routes.post('/echo', (ctx) => ({ parsed: objectBodyOf(ctx) ?? null, raw: ctx.rawBody }))
    })
    const json = await host.handle(withContext('/body/echo', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"a":1}',
    }))
    expect(await json.json()).toEqual({ parsed: { a: 1 }, raw: '{"a":1}' })

    const notJson = await host.handle(withContext('/body/echo', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'not json',
    }))
    expect(await notJson.json()).toEqual({ parsed: null, raw: 'not json' })
  })

  test('sse 形态：处理器返回的 Response 原样透传 text/event-stream', async () => {
    const { host } = build('/stream', (routes) => {
      routes.sse('/events', ({ query }) => {
        const encoder = new TextEncoder()
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(`event: changed\ndata: ${JSON.stringify(query['topic'] ?? '')}\n\n`))
            controller.close()
          },
        })
        return new Response(stream, { headers: { 'content-type': 'text/event-stream; charset=utf-8' } })
      })
    })
    const response = await host.handle(withContext('/stream/events?topic=alarms'))
    expect(response.headers.get('content-type')).toStartWith('text/event-stream')
    expect(await response.text()).toBe('event: changed\ndata: "alarms"\n\n')
  })

  test('ws 形态：handlers 的 open/message 回调经真实 WebSocket 收发', async () => {
    const { app, host } = build('/ws', (routes) => {
      routes.ws('/echo', {
        open: (ws) => (ws as { send(data: unknown): void }).send('welcome'),
        message: (ws, message) => (ws as { send(data: unknown): void }).send(`echo:${String(message)}`),
      })
    })
    expect(app.routes.map((route) => `${String(route.method)} ${route.path}`)).toEqual(['WS /ws/echo'])
    expect(host.routes.map((route) => String(route.method))).toEqual(['WS'])

    host.listen({ port: 0 })
    try {
      const port = host.server?.port
      expect(port).toBeDefined()
      const received: string[] = []
      const socket = new WebSocket(`ws://localhost:${port}/ws/echo`)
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
})

describe('runtime 注册器的失败路径', () => {
  test('宿主实例缺 verb 方法时立刻抛错，不假装注册成功', () => {
    const onlyGet = { get: () => undefined, routes: [] } as unknown as AnyElysia
    const routes = defineRuntimeRoutes(onlyGet)
    expect(() => routes.post('/x', () => ({ ok: true }))).toThrow(/不支持 POST/)
    expect(() => routes.ws('/ws', {})).toThrow(/不支持 WebSocket/)
  })

  test('同一 URL 上 GET 与 POST 并存不冲突；重复注册同方法的同一路径交给 Elysia 的原生行为', async () => {
    const { host } = build('/multi', (routes) => {
      routes.get('/item', () => ({ get: true })).post('/item', () => ({ post: true }))
    })
    const get = await host.handle(withContext('/multi/item'))
    expect(await get.json()).toEqual({ get: true })
    const post = await host.handle(withContext('/multi/item', { method: 'POST' }))
    expect(await post.json()).toEqual({ post: true })
  })
})
