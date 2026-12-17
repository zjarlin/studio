import { test, expect } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { openDatabase, type HostDatabase } from '@zjarlin/plugin-sdk/host'
import * as runtime from '../backend/tgm-runtime.mjs'
import {
  AgentToolStore,
  PiAgentChatEngine,
  type PiAgentSessionHandle,
  type PiChatRuntime,
} from '@zjarlin/system-agent-ui/backend/pi-agent-core'
import { AgentController } from '../backend/agent/controller.ts'
import { PagePromptStore } from '../backend/agent/page-prompts.ts'
import { PiConfigStore } from '../backend/agent/pi-config.ts'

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
  const db: HostDatabase = await openDatabase(`sqlite:${path.join(dir, 'studio.sqlite')}`, runtime)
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
