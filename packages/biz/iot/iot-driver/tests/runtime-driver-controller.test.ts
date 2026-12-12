import { afterEach, describe, expect, test } from 'bun:test'
import { principal } from '@zjarlin/platform-http-contract/shared'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import type { HttpPlugin, RouteSpec } from '@zjarlin/platform-http/backend'
import { RuntimeDriverController } from '../backend/controller/runtime-driver-controller.ts'
import { openSqlitePort, runtimeSource } from './support/runtime-driver-fixture.ts'

/**
 * `/iot/driver/runtime` 的 **HTTP 面契约**。
 *
 * ## 为什么同时守路由表与权限
 *
 * 九条端点的 `summary` / `tags` 决定接口库卡片；`anonymous` 缺席决定路由切面
 * 必须拦住匿名请求。这两条都只在路由注册结果里可见，调 service 看不出来。
 *
 * 权限分成两层：路由切面（`defineHttpPlugin` 自动装）负责「有没有登录」，处理器
 * 里的 `authorizeWrite()` 负责「有没有 `iot:driver:manage`」。只测 service 或只
 * 断言 `route.anonymous` 都会漏掉后者 —— 一个只读账号仍然能进处理器，而写接口
 * 会执行作者源码。所以这里直接调 `routeApp.handle()`，用真实请求走完两条闸门。
 *
 * ## 为什么用 `handle()` 而不是起 HTTP 服务器
 *
 * `handle()` 是适配器调用的同一入口：查询串、原字节体、`HttpContext` 与切面
 * 都在这一层装好，返回的也是处理器原始值 / 平台错误。它不会起端口，也不会把
 * 信封层掺进来；权限与状态码语义因此是**这一层**的事实。
 */

const ROUTE_KEY = '/iot/driver/runtime'
const WRITE_PERMISSION = 'iot:driver:manage'

const disposals: (() => Promise<void>)[] = []

afterEach(async () => {
  while (disposals.length > 0) await disposals.pop()?.()
})

async function controller(): Promise<RuntimeDriverController> {
  const { port, dispose } = await openSqlitePort()
  disposals.push(dispose)
  return new RuntimeDriverController(port)
}

const unauthorized = (): HttpContext => ({ principal: null })
const reader = (): HttpContext => httpContextOf(principal({ userId: 2, permissions: ['iot:driver:read'] }))
const manager = (): HttpContext => httpContextOf(principal({ userId: 3, permissions: [WRITE_PERMISSION] }))
const admin = (): HttpContext => httpContextOf(principal({ userId: 4, roles: ['super_admin'] }))

function httpContextOf(value: ReturnType<typeof principal>): HttpContext {
  return { principal: value, visitTenantId: value.tenantId ?? null, accessToken: null }
}

const idOf = (route: RouteSpec): string => `${route.method} ${route.path}`

async function call(
  app: HttpPlugin<HttpContext>,
  path: string,
  init: { method?: string; query?: string; body?: string; context?: HttpContext } = {},
): Promise<unknown> {
  const url = `http://localhost/admin-api${path}${init.query === undefined ? '' : `?${init.query}`}`
  const request = new Request(url, {
    method: init.method ?? 'GET',
    ...(init.body === undefined ? {} : {
      headers: { 'content-type': 'application/json' },
      body: init.body,
    }),
  })
  return await app.handle({
    request,
    path,
    query: new URL(request.url).searchParams,
    context: init.context ?? unauthorized(),
  })
}

describe('/iot/driver/runtime 的路由元数据', () => {
  test('九条端点，方法、路径与顺序都是契约', async () => {
    const routes = (await controller()).routeApp.routes
    expect(routes.map(idOf)).toEqual([
      'GET /iot/driver/runtime/list',
      'GET /iot/driver/runtime/get',
      'GET /iot/driver/runtime/template',
      'POST /iot/driver/runtime/validate',
      'POST /iot/driver/runtime',
      'PUT /iot/driver/runtime',
      'POST /iot/driver/runtime/enable',
      'POST /iot/driver/runtime/disable',
      'DELETE /iot/driver/runtime',
    ])
  })

  test('每条都有非空 summary 与中文分栏，且 summary 不是路径', async () => {
    const routes = (await controller()).routeApp.routes
    const problems: string[] = []
    for (const route of routes) {
      const summary = route.summary
      if (typeof summary !== 'string' || summary.trim() === '') {
        problems.push(`${idOf(route)}：缺 summary`)
        continue
      }
      if (summary.includes('/') || summary.includes('{')) problems.push(`${idOf(route)}：summary 像路径`)
      if (!route.tags?.includes('驱动运行时')) problems.push(`${idOf(route)}：缺「驱动运行时」标签`)
    }
    expect(problems).toEqual([])
  })

  test('九条都不是匿名路由（匿名会让写接口绕过登录）', async () => {
    for (const route of (await controller()).routeApp.routes) {
      expect({ route: idOf(route), anonymous: route.anonymous })
        .toEqual({ route: idOf(route), anonymous: undefined })
    }
  })

  test('不是字节通道：这九条都是纯 JSON', async () => {
    for (const route of (await controller()).routeApp.routes) {
      expect({ route: idOf(route), rawBody: route.rawBody, rawResponse: route.rawResponse })
        .toEqual({ route: idOf(route), rawBody: undefined, rawResponse: undefined })
    }
  })
})

describe('/iot/driver/runtime 的 HTTP 权限', () => {
  test('匿名请求在读端点就得到 401，处理器不执行', async () => {
    const app = (await controller()).routeApp
    await expect(call(app, `${ROUTE_KEY}/list`)).rejects.toMatchObject({
      kind: 'authentication',
      status: 401,
    })
  })

  test('只读账号可以 list 与模板，但所有写入口都是 403', async () => {
    const app = (await controller()).routeApp
    const rows = await call(app, `${ROUTE_KEY}/list`, { context: reader() })
    expect(Array.isArray(rows)).toBe(true)
    expect((rows as readonly { origin: string }[]).length).toBeGreaterThan(0)
    expect((rows as readonly { origin: string }[]).every((row) => row.origin === 'builtin')).toBe(true)
    expect(await call(app, `${ROUTE_KEY}/template`, { context: reader() })).toMatchObject({
      template: expect.stringContaining('export default function createDriver'),
    })

    for (const [method, path] of [
      ['POST', `${ROUTE_KEY}/validate`],
      ['POST', ROUTE_KEY],
      ['PUT', ROUTE_KEY],
      ['POST', `${ROUTE_KEY}/enable`],
      ['POST', `${ROUTE_KEY}/disable`],
      ['DELETE', ROUTE_KEY],
    ] as const) {
      await expect(call(app, path, { method, body: '{"source":"x"}', context: reader() }))
        .rejects.toMatchObject({ kind: 'authorization', status: 403 })
    }
  })

  test('校验端点的权限先于源码解析：只读账号的坏源码也只得到 403', async () => {
    const app = (await controller()).routeApp
    await expect(call(app, `${ROUTE_KEY}/validate`, {
      method: 'POST',
      body: '{"source":"export default function ("}',
      context: reader(),
    })).rejects.toMatchObject({ kind: 'authorization', status: 403 })
  })

  test('持有 iot:driver:manage 的写账号可以校验，坏源码是 200 + valid:false（不是 400）', async () => {
    const app = (await controller()).routeApp
    const payload = await call(app, `${ROUTE_KEY}/validate`, {
      method: 'POST',
      body: '{"source":"export default function ("}',
      context: manager(),
    })
    expect(payload).toMatchObject({
      valid: false,
      diagnostic: { code: 'SYNTAX' },
    })
  })

  test('super_admin 可以写：合法源码能创建草稿，且新行恒停用', async () => {
    const app = (await controller()).routeApp
    const created = await call(app, ROUTE_KEY, {
      method: 'POST',
      body: JSON.stringify({ source: runtimeSource(), name: '契约草稿' }),
      context: admin(),
    }) as { readonly id: string; readonly enabled: boolean; readonly name: string; readonly protocol: string }
    expect(created).toMatchObject({
      enabled: false,
      name: '契约草稿',
      protocol: 'contract-line',
    })
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/)
  })

  test('缺失 id 是 400，而不是把内置行当空串去查库', async () => {
    const app = (await controller()).routeApp
    await expect(call(app, `${ROUTE_KEY}/get`, { context: reader() }))
      .rejects.toMatchObject({ kind: 'validation', status: 400 })
  })
})

describe('/iot/driver/runtime 的端到端状态映射', () => {
  test('九条端点走完一轮：草稿 → 启用 → 停用 → 删除', async () => {
    const app = (await controller()).routeApp

    const created = await call(app, ROUTE_KEY, {
      method: 'POST',
      body: JSON.stringify({ source: runtimeSource(), name: '端到端草稿' }),
      context: admin(),
    }) as { readonly id: string; readonly protocol: string; readonly enabled: boolean }
    expect(created).toMatchObject({ protocol: 'contract-line', enabled: false })

    const draft = await call(app, `${ROUTE_KEY}/get`, {
      query: `id=${created.id}`,
      context: reader(),
    }) as { readonly source?: string; readonly enabled: boolean }
    expect(draft.enabled).toBe(false)
    expect(draft.source).toContain("protocol: 'contract-line'")

    const renamed = await call(app, ROUTE_KEY, {
      method: 'PUT',
      query: `id=${created.id}`,
      body: JSON.stringify({ source: runtimeSource(), name: '端到端改名' }),
      context: admin(),
    }) as { readonly name: string; readonly enabled: boolean; readonly version: number }
    expect(renamed).toMatchObject({ name: '端到端改名', enabled: false, version: 1 })

    const enabled = await call(app, `${ROUTE_KEY}/enable`, {
      method: 'POST',
      query: `id=${created.id}`,
      context: admin(),
    }) as { readonly enabled: boolean }
    expect(enabled.enabled).toBe(true)

    // 启用行的更新一旦改源码就回停用；删除启用行是 409。
    await expect(call(app, ROUTE_KEY, {
      method: 'DELETE',
      query: `id=${created.id}`,
      context: admin(),
    })).rejects.toMatchObject({ kind: 'conflict', status: 409 })

    const changed = await call(app, ROUTE_KEY, {
      method: 'PUT',
      query: `id=${created.id}`,
      body: JSON.stringify({ source: runtimeSource('contract-line', 9101) }),
      context: admin(),
    }) as { readonly enabled: boolean; readonly version: number }
    expect(changed).toMatchObject({ enabled: false, version: 2 })

    const disabled = await call(app, `${ROUTE_KEY}/disable`, {
      method: 'POST',
      query: `id=${created.id}`,
      context: admin(),
    }) as { readonly enabled: boolean }
    expect(disabled.enabled).toBe(false)

    expect(await call(app, ROUTE_KEY, {
      method: 'DELETE',
      query: `id=${created.id}`,
      context: admin(),
    })).toEqual({ ok: true })

    await expect(call(app, `${ROUTE_KEY}/get`, {
      query: `id=${created.id}`,
      context: reader(),
    })).rejects.toMatchObject({ kind: 'notFound', status: 404 })
  })

  test('内置行是只读的：从内置 id 发起写请求得到 400，列表里也不会出现运行期行', async () => {
    const app = (await controller()).routeApp
    const list = await call(app, `${ROUTE_KEY}/list`, { context: reader() }) as readonly {
      readonly id: string
      readonly origin: string
    }[]
    const builtin = list.find((row) => row.origin === 'builtin')
    if (builtin === undefined) throw new Error('内置驱动列表为空')

    await expect(call(app, ROUTE_KEY, {
      method: 'DELETE',
      query: `id=${encodeURIComponent(builtin.id)}`,
      context: admin(),
    })).rejects.toMatchObject({ kind: 'validation', status: 400 })

    const after = await call(app, `${ROUTE_KEY}/list`, { context: reader() }) as readonly { origin: string }[]
    expect(after.every((row) => row.origin === 'builtin')).toBe(true)
  })
})
