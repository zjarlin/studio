import { describe, expect, test } from 'bun:test'
import { treaty } from '@elysiajs/eden'
import type { Treaty } from '@elysiajs/eden/treaty2'

import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { ROUTE_CONTEXT } from '@zjarlin/platform-http/backend'

import {
  createTunnelApiApp,
  assertTunnelRoutes,
  type TunnelRouteService,
} from '../backend/index.ts'
import type { TunnelApiClient, TunnelRoutes } from '../shared/eden.ts'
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
  page: { items: [], total: 0, page: 1, pageSize: 20, pages: 1 },
  relay: null,
}

type Calls = {
  readonly list: Array<{ context: HttpContext; query: TunnelQuery }>
}

function fixture(): { service: TunnelRouteService; calls: Calls } {
  const calls: Calls = { list: [] }
  const service: TunnelRouteService = {
    async overview() {
      return OVERVIEW
    },
    async list(context, query) {
      calls.list.push({ context, query })
      return LIST_RESULT
    },
    async health() {
      return HEALTH
    },
  }
  return { service, calls }
}

function request(path: string): Request {
  const value = new Request(`http://localhost${path}`)
  ;(value as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] = CONTEXT
  return value
}

/** 把真实 Elysia App 包成 Eden 的进程内 fetcher；不启动 HTTP 监听。 */
function inProcessFetcher(app: ReturnType<typeof createTunnelApiApp>): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const incoming = new Request(url, init)
    ;(incoming as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] = CONTEXT
    return app.handle(incoming)
  }) as typeof fetch
}

describe('隧道 Eden 契约', () => {
  test('共享路由表与真实 App 的 ~Routes 在编译期对齐', () => {
    const { service } = fixture()
    const app = createTunnelApiApp(service)
    const routes: TunnelRoutes = assertTunnelRoutes(app)

    // `~Routes` 是 Elysia 的纯类型占位，运行期值为 null；这里只证明对齐函数可调用。
    expect(routes).toBeNull()
    expect(app.routes.map((route) => route.path).sort()).toEqual([
      '/tunnel/health',
      '/tunnel/list',
      '/tunnel/overview',
    ])
  })

  test('真实 App 经 Eden 请求三条路径，data 与 query 都由契约推导', async () => {
    const { service, calls } = fixture()
    const app = createTunnelApiApp(service)
    const api = treaty('http://localhost', { fetcher: inProcessFetcher(app), parseDate: false }) as unknown as TunnelApiClient

    const overview = await api.tunnel.overview.get()
    expect(overview.status).toBe(200)
    expect(overview.data).toEqual(OVERVIEW)

    const list = await api.tunnel.list.get({
      query: { search: 'web', visibility: 'public', sort: 'port', order: 'desc', page: 2, pageSize: 20 },
    })
    expect(list.status).toBe(200)
    expect(list.data).toEqual(LIST_RESULT)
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

    const health = await api.tunnel.health.get()
    expect(health.status).toBe(200)
    expect(health.data).toEqual(HEALTH)
  })

  test('Eden 推导的响应类型与模型一致', () => {
    type OverviewData = Awaited<ReturnType<TunnelApiClient['tunnel']['overview']['get']>>['data']
    type ListData = Awaited<ReturnType<TunnelApiClient['tunnel']['list']['get']>>['data']
    type HealthData = Awaited<ReturnType<TunnelApiClient['tunnel']['health']['get']>>['data']

    const overview: OverviewData = OVERVIEW
    const list: ListData = LIST_RESULT
    const health: HealthData = HEALTH
    expect([overview, list, health]).toEqual([OVERVIEW, LIST_RESULT, HEALTH])
  })

  test('非法路径与非法查询在类型层被拒绝', () => {
    // 这两条是负样本：`tsc` 报错才算契约还在约束页面调用。
    // 运行期不会执行到这里，用 never 函数把检查留在编译期。
    const reject = (_api: TunnelApiClient): void => {
      // @ts-expect-error 不存在路径 /tunnel/missing
      _api.tunnel.missing.get()
      // @ts-expect-error 非法 visibility 枚举
      _api.tunnel.list.get({ query: { visibility: 'secret' } })
    }
    expect(reject).toBeTypeOf('function')
  })

  test('真实 App 的响应类型被 Eden 包成 data/error 联合，而不是 any', async () => {
    const { service } = fixture()
    const app = createTunnelApiApp(service)
    const api = treaty('http://localhost', { fetcher: inProcessFetcher(app), parseDate: false }) as unknown as TunnelApiClient

    const response = await api.tunnel.overview.get()
    if (response.data !== null) {
      const overview: TunnelOverview = response.data
      expect(overview.health.availability).toBe('ready')
    } else {
      // 200 分支不应进入 error；写出来让联合类型被真实使用一次。
      expect(response.error).not.toBeNull()
    }
  })

  test('Treaty.Sign 不从后端 import，也能独立约束 query 与响应', () => {
    type Sign = Treaty.Sign<TunnelRoutes>
    type ListQuery = Parameters<Sign['tunnel']['list']['get']>[0]
    const params: ListQuery = { query: { page: 1, pageSize: 20 } }
    expect(params.query?.page).toBe(1)
  })

  test('请求带平台上下文时 401 分支仍由路由切面给出', async () => {
    const { service } = fixture()
    const app = createTunnelApiApp(service)
    const anonymous = await app.handle(new Request('http://localhost/tunnel/overview'))
    expect(anonymous.status).toBe(401)
    // 官方 Elysia 传输把平台错误写成 JSON 信封（`message` / `msg` / `kind`）；
    // 401 的判据是状态码 + 同一句文案 + `authentication`，不是纯文本。
    expect(await anonymous.json()).toMatchObject({
      message: '未登录或令牌已失效',
      msg: '未登录或令牌已失效',
      kind: 'authentication',
    })

    const authed = await app.handle(request('/tunnel/overview'))
    expect(authed.status).toBe(200)
  })
})
