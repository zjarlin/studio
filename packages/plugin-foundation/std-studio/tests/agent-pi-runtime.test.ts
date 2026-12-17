import { test, expect } from 'bun:test'
import { ShellPiRuntime } from '../backend/agent/pi-runtime.ts'

test('壳通过真实 Pi SDK 调用 OpenAI 兼容上游，并把页面提示词与上下文放进系统提示词', async () => {
  let requestBody: Record<string, any> | undefined
  let requestPath = ''
  const upstream = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url)
      requestPath = url.pathname
      requestBody = await request.json() as Record<string, any>
      const encoder = new TextEncoder()
      const chunk = (delta: Record<string, unknown>, finish: string | null = null) => `data: ${JSON.stringify({
        id: 'chatcmpl-test',
        object: 'chat.completion.chunk',
        created: 1,
        model: String(requestBody?.model ?? 'test-model'),
        choices: [{ index: 0, delta, finish_reason: finish }],
      })}\n\n`
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode(chunk({ role: 'assistant', content: 'pong' })))
          controller.enqueue(encoder.encode(chunk({}, 'stop')))
          controller.enqueue(encoder.encode('data: [DONE]\n\n'))
          controller.close()
        },
      })
      return new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
    },
  })
  try {
    const runtime = new ShellPiRuntime({
      baseUrl: `http://127.0.0.1:${upstream.port}`,
      apiKey: 'test-key',
      model: 'host-default-model',
    })
    const session = await runtime.open({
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
    expect(requestPath).toBe('/v1/chat/completions')
    expect(requestBody?.model).toBe('host-default-model')
    const system = requestBody?.messages?.[0]?.content as string
    expect(system).toContain('只回答当前页面的问题')
    expect(system).toContain('"/devices"')
    expect(requestBody?.tools).toBeUndefined()
  } finally {
    await upstream.stop(true)
  }
})


test('缺少部署配置或模型时在打开 Pi 会话前直接说明原因', async () => {
  await expect(new ShellPiRuntime({}).open({ prompt: '' })).rejects.toThrow('STD_PI_BASE_URL')
  await expect(new ShellPiRuntime({ baseUrl: 'http://127.0.0.1:1', apiKey: 'key' }).open({ prompt: '' }))
    .rejects.toThrow('STD_PI_MODEL')
  await expect(new ShellPiRuntime({ baseUrl: 'http://127.0.0.1:1', apiKey: 'key', model: 'm' }).open({
    agentCode: 'page:demo',
    prompt: '',
  })).rejects.toThrow('未配置智能体定义')
})
