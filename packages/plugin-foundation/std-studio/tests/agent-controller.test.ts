import { test, expect, setDefaultTimeout } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { openDatabase, type HostDatabase } from '@zjarlin/plugin-sdk/host'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import {
  AgentToolStore,
  PiAgentChatEngine,
  type PiAgentSessionHandle,
  type PiChatRuntime,
} from '@zjarlin/system-agent/backend/pi-agent-core'
import { AgentController } from '../backend/agent/controller.ts'
import { PagePromptStore } from '../backend/agent/page-prompts.ts'
import { PiConfigStore } from '../backend/agent/pi-config.ts'

// 每个用例都开一份 sqlite 夹具；CI runner 冷缓存时实测单例到 5.7s（#455），默认 5s 会误判超时。
setDefaultTimeout(30_000)

class FakeRuntime implements PiChatRuntime {
  opened: Parameters<PiChatRuntime['open']>[0] | undefined
  toolContext: unknown

  async open(request: Parameters<PiChatRuntime['open']>[0]): Promise<PiAgentSessionHandle> {
    this.opened = request
    return {
      prompt: async (_text, options = {}) => {
        const tool = request.tools?.find((item) => item.name === 'tenant_name')
        if (tool) {
          this.toolContext = await tool.execute({}, new AbortController().signal)
        }
        options.onText?.('你好')
        return '你好'
      },
      dispose: async () => {},
    }
  }
}

async function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), 'std-studio-agent-'))
  const db: HostDatabase = await openDatabase(`sqlite:${path.join(dir, 'studio.sqlite')}`, { postgresDriver, bunSqliteDriver })
  const prompts = new PagePromptStore(db)
  await prompts.init()
  const piConfig = new PiConfigStore(db)
  await piConfig.init()
  const tools = new AgentToolStore()
  tools.register({
    name: 'tenant_name',
    description: '读取当前租户',
    parameters: { type: 'object', properties: {} },
    execute: (_args, context) => ({ userId: context.userId, tenantId: context.tenantId }),
  })
  const pi = new FakeRuntime()
  const engine = new PiAgentChatEngine(
    pi,
    () => tools.list(),
    (pageKey, context) => prompts.get(context.tenantId ?? '', pageKey),
  )
  return {
    db,
    prompts,
    pi,
    piConfig,
    controller: new AgentController(prompts, piConfig, engine),
    close: async () => {
      await db.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

test('页面提示词按租户读写，只有管理员或匿名超管可保存', async () => {
  const f = await fixture()
  try {
    const operator = { tenant: 'a', user: 'alice', role: 'operator' as const, anonymous: false }
    const anonymous = { tenant: 'a', user: 'anonymous', role: 'admin' as const, anonymous: true }
    const put = (body: unknown, principal = operator) => f.controller.handle(
      new Request('http://localhost/api/agent/page-prompt', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      '/api/agent/page-prompt',
      principal,
    )
    expect((await put({ pageKey: '/alarm', prompt: '先读取设备' }))?.status).toBe(403)
    expect((await put({ pageKey: '/alarm', prompt: '先读取设备' }, anonymous))?.status).toBe(200)

    const read = async (tenant: string) => {
      const response = await f.controller.handle(
        new Request('http://localhost/api/agent/page-prompt?pageKey=%2Falarm'),
        '/api/agent/page-prompt',
        { ...operator, tenant },
      )
      return await response!.json()
    }
    expect(await read('a')).toEqual({ pageKey: '/alarm', prompt: '先读取设备', modelCode: '' })
    expect(await read('b')).toEqual({ pageKey: '/alarm', prompt: '', modelCode: '' })
    expect((await f.prompts.save('a', '/alarm', '新提示词', 'model-x', 'admin')).modelCode).toBe('model-x')
    expect((await f.prompts.get('a', '/alarm')).prompt).toBe('新提示词')
    // 只改提示词、不传 modelCode 时沿用已选模型；显式空串才清空。
    await put({ pageKey: '/alarm', prompt: '再次修改' }, anonymous)
    expect(await read('a')).toEqual({ pageKey: '/alarm', prompt: '再次修改', modelCode: 'model-x' })
    await put({ pageKey: '/alarm', prompt: '再次修改', modelCode: '' }, anonymous)
    expect(await read('a')).toEqual({ pageKey: '/alarm', prompt: '再次修改', modelCode: '' })
  } finally {
    await f.close()
  }
})

test('Pi SSE 复用页面提示词与领域工具，并向工具提供当前租户和字符串账号', async () => {
  const f = await fixture()
  try {
    await f.prompts.save('tenant-a', '/devices', '只查询当前租户的设备', '', 'admin')
    await f.prompts.save('tenant-b', '/devices', '另一租户的提示词', '', 'admin')
    const response = await f.controller.handle(
      new Request('http://localhost/api/agent/pi/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          runId: 'run-1',
          pageKey: '/devices',
          messages: [{ role: 'user', content: '当前租户是谁？' }],
          tools: [],
        }),
      }),
      '/api/agent/pi/chat',
      { tenant: 'tenant-a', user: 'alice', role: 'operator', anonymous: false },
    )
    expect(response?.status).toBe(200)
    const events = await response!.text()
    expect(events).toContain('event: text\ndata: {"text":"你好"}')
    expect(events).toContain('event: done\ndata: {"text":"你好"}')
    expect(f.pi.opened?.prompt).toBe('只查询当前租户的设备')
    expect(f.pi.toolContext).toEqual({ userId: 'alice', tenantId: 'tenant-a' })
  } finally {
    await f.close()
  }
})

test('Pi 请求在建立 SSE 前校验，非法请求得到 JSON 400', async () => {
  const f = await fixture()
  try {
    const response = await f.controller.handle(
      new Request('http://localhost/api/agent/pi/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ runId: 'run-1', pageKey: '/devices', messages: [], tools: [] }),
      }),
      '/api/agent/pi/chat',
      { tenant: 'a', user: 'alice', role: 'operator', anonymous: false },
    )
    expect(response?.status).toBe(400)
    expect((await response!.json()).message).toContain('消息数量')
  } finally {
    await f.close()
  }
})


test('页面助手运行时设置兼容端点保存 Base URL/API Key，并从网关 v1/models 读取自动建议', async () => {
  const f = await fixture()
  const originalFetch = globalThis.fetch
  try {
    const operator = { tenant: 'tenant-a', user: 'alice', role: 'operator' as const, anonymous: false }
    const anonymous = { tenant: 'tenant-a', user: 'anonymous', role: 'admin' as const, anonymous: true }
    const request = (method: string, path: string, body?: unknown, principal = anonymous) => f.controller.handle(
      new Request(`http://localhost${path}`, {
        method,
        ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      }),
      path,
      principal,
    )

    expect((await request('PUT', '/api/agent/settings', {
      baseUrl: 'https://gateway.example/', apiKey: 'sk-test-1234',
    }, operator))?.status).toBe(403)
    const saved = await request('PUT', '/api/agent/settings', {
      baseUrl: 'https://gateway.example/', apiKey: 'sk-test-1234',
    })
    expect(saved?.status).toBe(200)
    expect(await saved!.json()).toEqual({
      baseUrl: 'https://gateway.example', apiKeyConfigured: true, apiKeyMasked: '••••1234',
    })
    const settings = await request('GET', '/api/agent/settings')
    expect(await settings!.json()).toEqual({
      baseUrl: 'https://gateway.example', apiKeyConfigured: true, apiKeyMasked: '••••1234',
    })

    let requested = ''
    let authorization = ''
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      requested = String(url)
      authorization = new Headers(init?.headers).get('authorization') ?? ''
      return Response.json({ data: [{ id: 'model-b' }, { id: 'model-a' }, { id: 'model-a' }] })
    }) as typeof fetch
    const models = await request('GET', '/api/agent/models')
    expect(models?.status).toBe(200)
    expect(requested).toBe('https://gateway.example/v1/models')
    expect(authorization).toBe('Bearer sk-test-1234')
    expect(await models!.json()).toEqual([{ id: 'model-a' }, { id: 'model-b' }])
  } finally {
    globalThis.fetch = originalFetch
    await f.close()
  }
})
