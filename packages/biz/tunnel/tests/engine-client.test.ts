import { afterEach, describe, expect, test } from 'bun:test'
import { TunnelEngineClient } from '../backend/service/engine-client.ts'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

function respond(body: unknown, status = 200): void {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch
}

describe('隧道引擎客户端', () => {
  test('没配 URL / 令牌 → unconfigured，不发请求', async () => {
    let called = false
    globalThis.fetch = (async () => {
      called = true
      return new Response('{}')
    }) as unknown as typeof fetch
    const client = new TunnelEngineClient({ timeoutMs: 1000 })
    const health = await client.health()
    expect(health.availability).toBe('unconfigured')
    expect(called).toBe(false)
  })

  test('带令牌打 /agent/health，成功时 ready', async () => {
    let seenToken = ''
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      seenToken = String((init?.headers as Record<string, string>)['x-tunnel-agent-token'])
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }) as unknown as typeof fetch
    const client = new TunnelEngineClient({ url: 'http://127.0.0.1:8121', token: 't0ken', timeoutMs: 1000 })
    const health = await client.health()
    expect(health.availability).toBe('ready')
    expect(seenToken).toBe('t0ken')
  })

  test('401 翻成「令牌不匹配」，不是「连不上」', async () => {
    respond({ error: '令牌无效' }, 401)
    const client = new TunnelEngineClient({ url: 'http://127.0.0.1:8121', token: 'bad', timeoutMs: 1000 })
    const health = await client.health()
    expect(health.availability).toBe('unreachable')
    expect(health.detail).toContain('令牌')
  })

  test('连不上 → unreachable 且带原因（不抛异常）', async () => {
    globalThis.fetch = (async () => {
      throw new Error('connect ECONNREFUSED')
    }) as unknown as typeof fetch
    const client = new TunnelEngineClient({ url: 'http://127.0.0.1:8121', token: 't', timeoutMs: 1000 })
    const health = await client.health()
    expect(health.availability).toBe('unreachable')
    expect(health.detail).toContain('ECONNREFUSED')
  })

  test('分页参数按引擎同名键拼进查询串', async () => {
    let seenUrl = ''
    globalThis.fetch = (async (url: string | URL | Request) => {
      seenUrl = String(url)
      return new Response(JSON.stringify({ items: [], total: 0, page: 1, pageSize: 20, pages: 1 }), { status: 200 })
    }) as unknown as typeof fetch
    const client = new TunnelEngineClient({ url: 'http://127.0.0.1:8121', token: 't', timeoutMs: 1000 })
    await client.list({ search: 'web', visibility: 'public', sort: 'port', order: 'desc', page: 2, pageSize: 20 })
    const query = new URL(seenUrl).searchParams
    expect(query.get('search')).toBe('web')
    expect(query.get('visibility')).toBe('public')
    expect(query.get('sort')).toBe('port')
    expect(query.get('order')).toBe('desc')
    expect(query.get('page')).toBe('2')
    expect(query.get('pageSize')).toBe('20')
  })

  test('没有检索词时不带空参数（引擎会把空串当筛选词）', async () => {
    let seenUrl = ''
    globalThis.fetch = (async (url: string | URL | Request) => {
      seenUrl = String(url)
      return new Response(JSON.stringify({ items: [], total: 0, page: 1, pageSize: 20, pages: 1 }), { status: 200 })
    }) as unknown as typeof fetch
    const client = new TunnelEngineClient({ url: 'http://127.0.0.1:8121', token: 't', timeoutMs: 1000 })
    await client.list({ search: '' })
    expect(new URL(seenUrl).search).toBe('')
  })
})
