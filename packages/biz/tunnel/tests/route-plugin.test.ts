import { describe, expect, test } from 'bun:test'
import { Elysia } from 'elysia'

import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  createApiApp,
  createRoutePlugin,
  ROUTE_CONTEXT,
} from '@zjarlin/platform-http/backend'

import {
  createTunnelApiApp,
  tunnelPlugin,
  type TunnelApiApp,
  type TunnelRouteService,
} from '../backend/index.ts'
import type {
  TunnelHealth,
  TunnelListResult,
  TunnelOverview,
  TunnelQuery,
} from '../shared/models.ts'

const CONTEXT: HttpContext = {
  principal: {
    userId: 9,
    userType: 1,
    tenantId: '0',
    permissions: ['infra:tunnel:read'],
    roles: [],
  },
  visitTenantId: '0',
}

const HEALTH: TunnelHealth = {
  availability: 'ready',
  detail: '',
  checkedAt: '2026-12-08T00:00:00.000Z',
}

const OVERVIEW: TunnelOverview = { health: HEALTH, snapshot: null }

const LIST_RESULT: TunnelListResult = {
  health: HEALTH,
  page: { items: [], total: 0, page: 2, pageSize: 20, pages: 1 },
  relay: null,
}

type Calls = {
  readonly overview: HttpContext[]
  readonly list: Array<{ context: HttpContext; query: TunnelQuery }>
  readonly health: HttpContext[]
}

function fixture(): { service: TunnelRouteService; calls: Calls } {
  const calls: Calls = { overview: [], list: [], health: [] }
  const service: TunnelRouteService = {
    async overview(context) {
      calls.overview.push(context)
      return OVERVIEW
    },
    async list(context, query) {
      calls.list.push({ context, query })
      return LIST_RESULT
    },
    async health(context) {
      calls.health.push(context)
      return HEALTH
    },
  }
  return { service, calls }
}

function request(path: string): Request {
  const request = new Request(`http://localhost${path}`)
  ;(request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] = CONTEXT
  return request
}

describe('隧道官方 Elysia 插件', () => {
  test('宿主 .use() 后三条路由均可响应且 ~Routes 可见', async () => {
    const { service } = fixture()
    const plugin = tunnelPlugin(service)

    type Routes = typeof plugin['~Routes']
    type TunnelRoutes = Routes['tunnel']
    const routeKeys: Array<keyof TunnelRoutes> = ['overview', 'list', 'health']
    expect(routeKeys).toHaveLength(3)

    const host = new Elysia().use(plugin)
    const overview = await host.handle(request('/tunnel/overview'))
    const list = await host.handle(request('/tunnel/list?search=web&page=2&pageSize=20'))
    const health = await host.handle(request('/tunnel/health'))

    expect(overview.status).toBe(200)
    expect(await overview.json()).toEqual(OVERVIEW)
    expect(list.status).toBe(200)
    expect(await list.json()).toEqual(LIST_RESULT)
    expect(health.status).toBe(200)
    expect(await health.json()).toEqual(HEALTH)
  })

  test('列表插件沿用查询串收窄，并把完整上下文交给服务', async () => {
    const { service, calls } = fixture()
    const host = new Elysia().use(tunnelPlugin(service))

    const response = await host.handle(
      request('/tunnel/list?search=web&visibility=public&sort=port&order=desc&page=2&pageSize=20'),
    )

    expect(response.status).toBe(200)
    expect(calls.list).toEqual([
      {
        context: CONTEXT,
        query: {
          search: 'web',
          visibility: 'public',
          sort: 'port',
          order: 'desc',
          page: 2,
          pageSize: 20,
        },
      },
    ])
  })

  test('缺少鉴权上下文时插件路由仍返回 401，服务不会被调用', async () => {
    const { service, calls } = fixture()
    const host = new Elysia().use(tunnelPlugin(service))

    const response = await host.handle(new Request('http://localhost/tunnel/overview'))

    expect(response.status).toBe(401)
    expect(await response.text()).toBe('未登录或令牌已失效')
    expect(calls.overview).toEqual([])
  })

  test('单 App 组合 tunnel 与第二插件后 ~Routes 同时保留两棵路由树', async () => {
    const { service } = fixture()
    const postProbe = createRoutePlugin(
      { name: 'system-post-probe', prefix: '/system/post' },
      (app) => app.get('/page', () => ({ total: 0, items: [] })),
    )

    const app = createApiApp(
      { name: 'tunnel-app-probe' },
      [tunnelPlugin(service), postProbe],
    )

    type Routes = typeof app['~Routes']
    const prefixes: Array<keyof Routes> = ['tunnel', 'system']
    expect(prefixes).toEqual(['tunnel', 'system'])
    expect(app.routes.map((route) => route.path).sort()).toEqual([
      '/system/post/page',
      '/tunnel/health',
      '/tunnel/list',
      '/tunnel/overview',
    ])

    const overview = await app.handle(request('/tunnel/overview'))
    const page = await app.handle(request('/system/post/page'))
    expect(overview.status).toBe(200)
    expect(await overview.json()).toEqual(OVERVIEW)
    expect(page.status).toBe(200)
    expect(await page.json()).toEqual({ total: 0, items: [] })
  })

  test('TunnelApiApp 类型出口保留三条路径，且每次创建独立 App', async () => {
    const { service } = fixture()
    const first = createTunnelApiApp(service)
    const second = createTunnelApiApp(service)

    type Routes = TunnelApiApp['~Routes']
    type TunnelRoutes = Routes['tunnel']
    const routeKeys: Array<keyof TunnelRoutes> = ['overview', 'list', 'health']
    expect(routeKeys).toHaveLength(3)
    expect(first).not.toBe(second)
    expect(first.routes.map((route) => route.path).sort()).toEqual([
      '/tunnel/health',
      '/tunnel/list',
      '/tunnel/overview',
    ])

    const response = await first.handle(request('/tunnel/health'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(HEALTH)
  })
})
