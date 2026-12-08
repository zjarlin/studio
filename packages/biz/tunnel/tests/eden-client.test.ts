import { describe, expect, test } from 'bun:test'

import { createRequestClient } from '../../../common/ui-kit/frontend/config/axios/transport.mjs'
import type { RequestClient } from '@zjarlin/http/contract'

import { HttpTunnelServiceImpl } from '../frontend/api.ts'
import type { TunnelListResult, TunnelOverview } from '../shared/models.ts'

const HEALTH = {
  availability: 'ready' as const,
  detail: '',
  checkedAt: '2026-12-08T00:00:00.000Z',
}

const OVERVIEW: TunnelOverview = { health: HEALTH, snapshot: null }

const LIST: TunnelListResult = {
  health: HEALTH,
  page: { items: [], total: 0, page: 1, pageSize: 20, pages: 1 },
  relay: null,
}

/**
 * 真实策略层 + 可替换的网络跳。
 *
 * 不用手写 `RequestClient` 夹具：Eden 的 `{code,data,msg}` 兼容发生在 `raw`
 * 内部，假 raw 会让测试通过而生产把整封信封当模型。
 */
function clientOf(fetcher: (url: string, init: RequestInit) => Promise<Response>): RequestClient {
  return createRequestClient({
    mode: 'api',
    apiBase: '/admin-api',
    session: () => ({ accessToken: 'test-token', tenantId: '7' }),
    demo: {
      request: () => {
        throw new Error('本用例只走 API')
      },
    },
    fetcher,
  }) as unknown as RequestClient
}

function envelope(data: unknown): Response {
  return Response.json({ code: 0, data, msg: '' })
}

describe('隧道 Eden 前端客户端', () => {
  test('三条 GET 经 Eden 调用，旧信封被解包成模型', async () => {
    const calls: Array<{ url: string; method: string; auth: string | null; tenant: string | null }> = []
    const service = new HttpTunnelServiceImpl(
      clientOf(async (url, init) => {
        calls.push({
          url,
          method: init.method ?? 'GET',
          auth: new Headers(init.headers).get('Authorization'),
          tenant: new Headers(init.headers).get('tenant-id'),
        })
        if (url.endsWith('/overview')) return envelope(OVERVIEW)
        if (url.includes('/list')) return envelope(LIST)
        return envelope(HEALTH)
      }),
    )

    expect(await service.overview()).toEqual(OVERVIEW)
    expect(await service.list({ search: 'web', page: 2, pageSize: 20 })).toEqual(LIST)
    expect(await service.health()).toEqual(HEALTH)

    expect(calls.map((call) => call.method)).toEqual(['GET', 'GET', 'GET'])
    expect(calls[1]?.url).toContain('/admin-api/tunnel/list?')
    expect(calls[1]?.url).toContain('search=web')
    expect(calls[1]?.url).toContain('page=2')
    expect(calls.every((call) => call.auth === 'Bearer test-token')).toBe(true)
    expect(calls.every((call) => call.tenant === '7')).toBe(true)
  })

  test('业务码 401 在策略层抛出原文案，页面拿到可展示的错误', async () => {
    const service = new HttpTunnelServiceImpl(
      clientOf(async () => Response.json({ code: 401, msg: '登录已过期' })),
    )
    await expect(service.overview()).rejects.toThrow('登录已过期')
  })

  test('Eden 成功响应缺少 data 时明确报错，不把 null 当成模型', async () => {
    const service = new HttpTunnelServiceImpl(
      clientOf(async () => new Response(null, { status: 204 })),
    )
    await expect(service.overview()).rejects.toThrow('API 响应缺少 data。')
  })

  test('HTTP 401 经策略层刷新后重放，页面最终拿到模型', async () => {
    let refreshes = 0
    let attempts = 0
    const service = new HttpTunnelServiceImpl(
      createRequestClient({
        mode: 'api',
        apiBase: '/admin-api',
        session: () => ({ accessToken: 'stale' }),
        refreshSession: async () => {
          refreshes += 1
          return true
        },
        demo: {
          request: () => {
            throw new Error('本用例只走 API')
          },
        },
        fetcher: async () => {
          attempts += 1
          return attempts === 1 ? new Response(null, { status: 401 }) : envelope(OVERVIEW)
        },
      }) as unknown as RequestClient,
    )

    expect(await service.overview()).toEqual(OVERVIEW)
    expect(refreshes).toBe(1)
    expect(attempts).toBe(2)
  })

  test('业务码 401 先刷新再重放，而不是直接让页面报错', async () => {
    let refreshes = 0
    let attempts = 0
    const service = new HttpTunnelServiceImpl(
      createRequestClient({
        mode: 'api',
        apiBase: '/admin-api',
        session: () => ({ accessToken: 'stale', tenantId: '7' }),
        refreshSession: async () => {
          refreshes += 1
          return true
        },
        demo: {
          request: () => {
            throw new Error('本用例只走 API')
          },
        },
        fetcher: async () => {
          attempts += 1
          return attempts === 1
            ? Response.json({ code: 401, msg: '登录已过期' })
            : envelope(HEALTH)
        },
      }) as unknown as RequestClient,
    )

    expect(await service.health()).toEqual(HEALTH)
    expect(refreshes).toBe(1)
    expect(attempts).toBe(2)
  })

  test('业务 403 进入 Eden error 分支，页面展示服务端原因', async () => {
    const service = new HttpTunnelServiceImpl(
      clientOf(async () => Response.json({ code: 403, msg: '没有隧道读取权限' })),
    )
    await expect(service.overview()).rejects.toThrow('没有隧道读取权限')
  })
})
