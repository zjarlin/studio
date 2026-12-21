import { test, expect } from 'bun:test'
import { ShellPiRuntime } from '../backend/agent/pi-runtime.ts'

function responsesStream(text: string): Response {
  const encoder = new TextEncoder()
  const message = {
    type: 'message', id: 'msg-test', role: 'assistant', status: 'completed',
    content: [{ type: 'output_text', text }],
  }
  const event = (type: string, value: Record<string, unknown>) =>
    `event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`
  return new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(event('response.output_item.added', {
        output_index: 0, item: { type: 'message', id: 'msg-test', role: 'assistant', status: 'in_progress', content: [] },
      })))
      controller.enqueue(encoder.encode(event('response.output_text.delta', {
        output_index: 0, content_index: 0, delta: text,
      })))
      controller.enqueue(encoder.encode(event('response.output_item.done', { output_index: 0, item: message })))
      controller.enqueue(encoder.encode(event('response.completed', {
        response: { id: 'resp-test', status: 'completed', output: [message] },
      })))
      controller.close()
    },
  }), { headers: { 'content-type': 'text/event-stream' } })
}

test('壳通过真实 Pi SDK 调用 OpenAI 兼容上游，并把页面提示词与上下文放进系统提示词', async () => {
  let requestBody: Record<string, any> | undefined
  let requestPath = ''
  const upstream = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url)
      requestPath = url.pathname
      requestBody = await request.json() as Record<string, any>
      return responsesStream('pong')
    },
  })
  try {
    const runtime = new ShellPiRuntime(async tenant => tenant === 'tenant-a' ? {
      baseUrl: `http://127.0.0.1:${upstream.port}`,
      apiKey: 'test-key',
      model: 'host-default-model',
    } : undefined)
    const session = await runtime.open({
      tenant: 'tenant-a',
      prompt: '只回答当前页面的问题',
      context: { pageKey: '/devices', route: '/devices' },
    })
    let streamed = ''
    try {
      const final = await session.prompt('ping', {
        onText: (delta) => { streamed += delta },
      })
      expect(final).toBe('pong')
      expect(streamed).toBe('pong')
    } finally {
      await session.dispose()
    }
    expect(requestPath).toBe('/v1/responses')
    expect(requestBody?.model).toBe('host-default-model')
    const input = JSON.stringify(requestBody?.input)
    expect(input).toContain('只回答当前页面的问题')
    expect(input).toContain('pageKey')
    expect(requestBody?.tools).toBeUndefined()
  } finally {
    await upstream.stop(true)
  }
})


test('缺少租户配置或模型时在打开 Pi 会话前直接说明原因', async () => {
  const noConfig = new ShellPiRuntime(async () => undefined)
  await expect(noConfig.open({ tenant: 'tenant-a', prompt: '' }))
    .rejects.toThrow('页面助手未启用')
  const noModel = new ShellPiRuntime(async () => ({ baseUrl: 'http://127.0.0.1:1', apiKey: 'key' }))
  await expect(noModel.open({ tenant: 'tenant-a', prompt: '' }))
    .rejects.toThrow('页面助手缺少模型')
  const configured = new ShellPiRuntime(async () => ({
    baseUrl: 'http://127.0.0.1:1', apiKey: 'key', model: 'm',
  }))
  await expect(configured.open({
    tenant: 'tenant-a', agentCode: 'page:demo', prompt: '',
  })).rejects.toThrow('未配置智能体定义')
})

test('租户配置为空时由 Codex 供应商接管，部署默认模型 auto-free 优先于 Codex 自身默认值', async () => {
  let authorization = ''
  let model = ''
  const upstream = Bun.serve({
    port: 0,
    async fetch(request) {
      authorization = request.headers.get('authorization') ?? ''
      const body = await request.json() as Record<string, any>
      model = String(body.model ?? '')
      return responsesStream('ok')
    },
  })
  try {
    const runtime = new ShellPiRuntime(
      async () => ({}),
      {
        loadCodexConfig: async () => ({
          baseUrl: `http://127.0.0.1:${upstream.port}`, apiKey: 'codex-token', model: 'config-model',
        }),
        defaultModel: 'auto-free',
      },
    )
    const session = await runtime.open({ tenant: 'tenant-a', prompt: 'page' })
    try {
      expect(await session.prompt('ping')).toBe('ok')
    } finally {
      await session.dispose()
    }
    expect(authorization).toBe('Bearer codex-token')
    expect(model).toBe('auto-free')
  } finally {
    await upstream.stop(true)
  }
})
