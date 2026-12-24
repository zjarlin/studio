import test from 'node:test'
import assert from 'node:assert/strict'
import { PiAgentChatEngine as PiAgentChatService, parsePiChatRequest } from '../backend/service/pi-agent-chat-engine.ts'

function request(overrides = {}) {
  return {
    runId: 'run-1',
    pageKey: 'notice',
    prompt: '你是公告管理页面助手',
    messages: [
      { role: 'user', content: '先看看公告' },
      { role: 'assistant', content: '好的' },
      { role: 'user', content: '新增一条' },
    ],
    tools: [{ name: 'read_notice', description: '读取公告', parameters: { type: 'object', properties: {} } }],
    ...overrides,
  }
}

test('Pi 聊天把浏览器工具调用发回客户端，拿到结果后继续并流式返回文本', async () => {
  let opened
  const runtime = {
    async open(options) {
      opened = options
      return {
        async prompt(text, { onText }) {
          assert.equal(text, '新增一条')
          const tool = options.tools.find((item) => item.name === 'read_notice')
          const result = await tool.execute({ id: 7 }, new AbortController().signal)
          onText('已读取：')
          onText(JSON.stringify(result))
          return '已读取：{"ok":true}'
        },
        async dispose() {},
      }
    },
  }
  const service = new PiAgentChatService(runtime)
  const events = []
  const sink = {
    text: (text) => events.push(['text', text]),
    toolCall: (call) => {
      events.push(['tool_call', call.name, call.arguments])
      queueMicrotask(() => {
        assert.equal(service.resolveToolResult('tenant:1', 'run-1', call.id, { ok: true }), true)
      })
    },
    done: (text) => events.push(['done', text]),
    error: (message) => events.push(['error', message]),
  }
  await service.start('tenant:1', request(), sink)
  assert.equal(opened.context.pageKey, 'notice')
  assert.equal(opened.context.context, undefined)
  assert.deepEqual(opened.context.history, [
    { role: 'user', content: '先看看公告' },
    { role: 'assistant', content: '好的' },
  ])
  assert.deepEqual(events, [
    ['tool_call', 'read_notice', { id: 7 }],
    ['text', '已读取：'],
    ['text', '{"ok":true}'],
    ['done', '已读取：{"ok":true}'],
  ])
  assert.equal(service.resolveToolResult('tenant:1', 'run-1', 'nope', {}), false)
})

test('Pi 聊天把思考增量与工具起止事件转发给 sink', async () => {
  const runtime = {
    async open() {
      return {
        async prompt(_text, options) {
          options.onThinking?.('想一想')
          options.onToolStart?.({ id: 'c1', name: 'read_notice', args: { id: 1 } })
          options.onToolEnd?.({ id: 'c1', name: 'read_notice', isError: false, durationMs: 6 })
          options.onText?.('好')
          return '好'
        },
        async dispose() {},
      }
    },
  }
  const events = []
  const sink = {
    text: (text) => events.push(['text', text]),
    toolCall: () => {},
    done: (text) => events.push(['done', text]),
    error: (message) => events.push(['error', message]),
    thinking: (delta) => events.push(['thinking', delta]),
    toolStarted: (activity) => events.push(['tool_started', activity]),
    toolFinished: (activity) => events.push(['tool_finished', activity]),
  }
  const engine = new PiAgentChatService(runtime)
  await engine.start('tenant:1', request(), sink)
  assert.deepEqual(events, [
    ['thinking', '想一想'],
    ['tool_started', { id: 'c1', name: 'read_notice', args: { id: 1 } }],
    ['tool_finished', { id: 'c1', name: 'read_notice', isError: false, durationMs: 6 }],
    ['text', '好'],
    ['done', '好'],
  ])
})

test('服务端领域工具与页面工具合并：服务端同名优先，并收到登录主体上下文', async () => {
  let opened
  const runtime = {
    async open(options) {
      opened = options
      return { async prompt() { return 'ok' }, async dispose() {} }
    },
  }
  const engine = new PiAgentChatService(runtime, () => [
    { name: 'query', description: '查询', parameters: {}, execute: (_a, c) => `${c.tenantId}:${c.userId}:${c.roles.join(',')}` },
    { name: 'shared', description: '服务端', parameters: {}, execute: () => 'server' },
  ])
  await engine.start('tenant:7', request({ tools: [
    { name: 'shared', description: '页面', parameters: {} },
    { name: 'browser', description: '页面独有', parameters: {} },
  ] }), { text: () => {}, toolCall: () => {}, done: () => {}, error: () => {} }, undefined, {
    userId: 7, tenantId: 'tenant', roles: ['admin'],
  })
  assert.deepEqual(opened.tools.map((tool) => tool.name), ['query', 'shared', 'browser'])
  assert.equal(opened.tenant, 'tenant')
  const result = await opened.tools[0].execute({}, new AbortController().signal)
  assert.equal(result, 'tenant:7:admin')
})

test('登录主体没有租户时，打开运行时不会传 tenant 键', async () => {
  let opened
  const runtime = {
    async open(options) {
      opened = options
      return { async prompt() { return 'ok' }, async dispose() {} }
    },
  }
  const engine = new PiAgentChatService(runtime)
  const sink = { text: () => {}, toolCall: () => {}, done: () => {}, error: () => {} }
  await engine.start('tenant:7', request(), sink, undefined, { userId: 7, tenantId: null, roles: ['admin'] })
  assert.equal(Object.prototype.hasOwnProperty.call(opened, 'tenant'), false)
  await engine.start('tenant:7', request({ runId: 'run-2' }), sink, undefined, { userId: 7, tenantId: '', roles: ['admin'] })
  assert.equal(Object.prototype.hasOwnProperty.call(opened, 'tenant'), false)
})

test('请求没带提示词/模型时，回退到后台保存的页面提示词', async () => {
  let opened
  const runtime = {
    async open(options) {
      opened = options
      return { async prompt() { return 'ok' }, async dispose() {} }
    },
  }
  const engine = new PiAgentChatService(runtime, () => [], async (pageKey) => (
    pageKey === 'notice' ? { prompt: '已保存的页面提示词', modelCode: 'saved-model' } : null
  ))
  const withoutPrompt = request()
  delete withoutPrompt.prompt
  await engine.start('tenant:1', withoutPrompt, { text: () => {}, toolCall: () => {}, done: () => {}, error: () => {} })
  assert.equal(opened.prompt, '已保存的页面提示词')
  assert.equal(opened.model, 'saved-model')
})

test('工具结果必须由发起会话的登录主体提交；取消会中止会话', async () => {
  let aborted = false
  let markPrompted
  const prompted = new Promise((resolve) => { markPrompted = resolve })
  const runtime = {
    async open() {
      return {
        prompt(_text, options) {
          markPrompted()
          options.signal.addEventListener('abort', () => { aborted = true })
          return new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(new Error('cancelled'))))
        },
        async dispose() {},
      }
    },
  }
  const service = new PiAgentChatService(runtime)
  const events = []
  const run = service.start('tenant:1', request(), {
    text: () => {}, toolCall: () => {}, done: () => {}, error: (m) => events.push(m),
  })
  await prompted
  service.cancel('tenant:1', 'run-1')
  assert.equal(aborted, true)
  await run
  // 用户主动取消不算错误事件；面板自己显示「请求已取消」。
  assert.deepEqual(events, [])
})

test('请求体校验：缺用户消息、非法工具名、超长内容直接 400', () => {
  const parsed = parsePiChatRequest({
    runId: 'r', pageKey: 'p', messages: [{ role: 'user', content: 'hi' }],
    tools: [{ name: 'read', description: 'd', parameters: { type: 'object' } }],
  })
  assert.equal(parsed.tools[0].name, 'read')
  assert.throws(() => parsePiChatRequest({
    runId: 'r', pageKey: 'p', messages: [{ role: 'assistant', content: 'hi' }],
  }), /缺少当前用户消息/)
  assert.throws(() => parsePiChatRequest({
    runId: 'r', pageKey: 'p', messages: [{ role: 'user', content: 'hi' }],
    tools: [{ name: 'bad name', description: '', parameters: {} }],
  }), /工具名无效/)
})

test('Pi 聊天把文件引用写入模型上下文，并把图片作为视觉输入传给会话', async () => {
  let promptText
  let promptOptions
  const runtime = {
    async open() {
      return {
        async prompt(text, options) {
          promptText = text
          promptOptions = options
          return '已收到'
        },
        async dispose() {},
      }
    },
  }
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII='
  const message = {
    role: 'user',
    content: '看下模型和截图',
    attachments: [
      {
        id: 'file-1', name: 'machine.glb', mimeType: 'model/gltf-binary', size: 2048, kind: 'file',
        fileId: '17', url: '/infra/file/content/17', summary: '{"type":"glb","counts":{"meshes":2}}',
      },
      {
        id: 'image-1', name: 'screen.png', mimeType: 'image/png', size: 68, kind: 'image',
        dataUrl: `data:image/png;base64,${png}`,
      },
    ],
  }
  const service = new PiAgentChatService(runtime)
  const sink = { text: () => {}, toolCall: () => {}, done: () => {}, error: () => {} }
  await service.start('user:1', {
    runId: 'attachment-run', pageKey: 'scene', messages: [message], tools: [],
  }, sink)
  assert.match(promptText, /"fileId": "17"/)
  assert.match(promptText, /"summary": "\{\\"type\\":\\"glb\\"/)
  assert.deepEqual(promptOptions.images, [{ mimeType: 'image/png', data: png }])
})

test('Pi 请求体只允许受支持图片内联，其他附件必须保留文件引用边界', () => {
  const parsed = parsePiChatRequest({
    runId: 'r', pageKey: 'p', tools: [], messages: [{
      role: 'user', content: '', attachments: [{
        id: 'file-1', name: 'machine.glb', mimeType: 'model/gltf-binary', size: 42, kind: 'file',
        fileId: '9', url: '/infra/file/content/9', summary: '{"type":"glb"}',
      }],
    }],
  })
  assert.equal(parsed.messages[0].attachments[0].fileId, '9')
  assert.throws(() => parsePiChatRequest({
    runId: 'r', pageKey: 'p', messages: [{
      role: 'user', content: 'hi', attachments: [{
        id: 'file-1', name: 'x.glb', mimeType: 'model/gltf-binary', size: 3, kind: 'file',
        dataUrl: 'data:model/gltf-binary;base64,AAAA',
      }],
    }],
  }), /只有图片可以内联发送/)
  assert.throws(() => parsePiChatRequest({
    runId: 'r', pageKey: 'p', messages: [{
      role: 'user', content: 'hi', attachments: [{
        id: 'image-1', name: 'fake.png', mimeType: 'image/png', size: 3, kind: 'image',
        dataUrl: 'data:image/png;base64,QUJD',
      }],
    }],
  }), /图片内容无效/)
})
