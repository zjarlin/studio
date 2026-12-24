import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createPiAgentSession } from '../backend/service/pi-agent-session.ts'

function fakeSdk(overrides = {}) {
  const state = {
    created: undefined, runtimeKey: undefined, loaderOptions: undefined, disposed: 0,
    promptHook: undefined, promptImpl: undefined,
  }
  let deliver
  state.emit = (event) => deliver?.(event)
  class DefaultResourceLoader {
    constructor(options) { state.loaderOptions = options }
    async reload() {}
  }
  const sdk = {
    DefaultResourceLoader,
    SessionManager: { inMemory: () => ({ kind: 'memory' }) },
    ModelRuntime: {
      async create() {
        return {
          getModel: (_provider, model) => ({ id: model }),
          setRuntimeApiKey: async (_provider, key) => { state.runtimeKey = key },
        }
      },
    },
    async createAgentSession(options) {
      state.created = options
      return {
        session: {
          subscribe(listener) { deliver = listener; return () => { deliver = undefined } },
          async prompt(text, options) {
            state.lastPrompt = text
            state.lastPromptOptions = options
            if (state.promptHook) await state.promptHook()
            if (state.promptImpl) await state.promptImpl(text)
            deliver?.({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: '你好，' } })
            deliver?.({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: '我在。' } })
          },
          async abort() { state.aborted = true },
          getLastAssistantText: () => '你好，我在。',
          dispose: async () => { state.disposed += 1 },
        },
      }
    },
    ...overrides,
  }
  return { sdk, state }
}

test('Pi 会话禁用内置工具，只有白名单工具可执行', async () => {
  const { sdk, state } = fakeSdk()
  const handle = await createPiAgentSession(sdk, {
    baseUrl: 'http://127.0.0.1:1234',
    apiKey: 'sk-secret',
    model: 'demo-model',
    prompt: '你是公告管理页面助手。',
    context: { page: 'notice' },
    tools: [{
      name: 'read_notice',
      description: '读取当前公告',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      execute: (args) => ({ args }),
    }],
  })
  assert.equal(state.created.noTools, 'builtin')
  assert.equal(state.loaderOptions.noExtensions, true)
  assert.equal(state.loaderOptions.noSkills, true)
  assert.equal(state.loaderOptions.noPromptTemplates, true)
  assert.equal(state.loaderOptions.noThemes, true)
  assert.equal(state.loaderOptions.noContextFiles, true)
  assert.equal(state.created.sessionManager.kind, 'memory')
  assert.equal(state.runtimeKey, 'sk-secret')
  const prompt = state.loaderOptions.systemPromptOverride()
  assert.match(prompt, /公告管理页面助手/)
  assert.match(prompt, /"page":"notice"/)
  assert.deepEqual(state.loaderOptions.appendSystemPromptOverride(), [])

  const tool = state.created.customTools[0]
  assert.equal(tool.name, 'read_notice')
  let result
  state.promptHook = async () => {
    result = await tool.execute('call-1', { id: 1 }, undefined)
  }

  // 模型配置落在临时目录，文件里不写真实 Key。
  const models = JSON.parse(readFileSync(`${state.created.agentDir}/models.json`, 'utf8'))
  assert.equal(models.providers.studio.baseUrl, 'http://127.0.0.1:1234/v1')
  assert.equal(models.providers.studio.apiKey, 'runtime')
  assert.equal(models.providers.studio.models[0].id, 'demo-model')
  assert.deepEqual(models.providers.studio.models[0].input, ['text', 'image'])
  assert.equal(models.providers.studio.api, 'openai-responses')

  const chunks = []
  const text = await handle.prompt('查看公告', { onText: (delta) => chunks.push(delta) })
  assert.equal(text, '你好，我在。')
  assert.deepEqual(chunks, ['你好，', '我在。'])
  assert.deepEqual(result, { content: [{ type: 'text', text: '{"args":{"id":1}}' }], details: {} })
  assert.equal(state.lastPrompt, '查看公告')

  await handle.dispose()
  assert.equal(state.disposed, 1)
})

test('Pi 会话转发思考增量与工具起止事件，工具错误附带错误文本', async () => {
  const { sdk, state } = fakeSdk()
  const handle = await createPiAgentSession(sdk, {
    baseUrl: 'http://127.0.0.1:1234',
    apiKey: 'k',
    model: 'demo-model',
    prompt: '页面助手',
    tools: [],
  })
  const thinking = []
  const starts = []
  const ends = []
  state.promptHook = async () => {
    state.emit({ type: 'message_update', assistantMessageEvent: { type: 'thinking_delta', delta: '先看页面，' } })
    state.emit({ type: 'message_update', assistantMessageEvent: { type: 'thinking_delta', delta: '再读公告。' } })
    state.emit({ type: 'tool_execution_start', toolCallId: 'c1', toolName: 'read_notice', args: { id: 1 } })
    state.emit({ type: 'tool_execution_end', toolCallId: 'c1', toolName: 'read_notice', isError: false, durationMs: 42, result: { content: [] } })
    state.emit({ type: 'tool_execution_end', toolCallId: 'c2', toolName: 'read_notice', isError: true, result: { content: [{ type: 'text', text: '权限不足' }] } })
  }
  await handle.prompt('看看公告', {
    onThinking: (delta) => thinking.push(delta),
    onToolStart: (activity) => starts.push(activity),
    onToolEnd: (activity) => ends.push(activity),
  })
  assert.deepEqual(thinking, ['先看页面，', '再读公告。'])
  assert.deepEqual(starts, [{ id: 'c1', name: 'read_notice', args: { id: 1 } }])
  assert.deepEqual(ends, [
    { id: 'c1', name: 'read_notice', isError: false, durationMs: 42 },
    { id: 'c2', name: 'read_notice', isError: true, error: '权限不足' },
  ])
})

test('浏览器工具可通过受控内容信封把桌面截图交给 Pi 模型', async () => {
  const { sdk, state } = fakeSdk()
  const handle = await createPiAgentSession(sdk, {
    baseUrl: 'http://127.0.0.1:1234',
    apiKey: 'k',
    model: 'vision-model',
    prompt: '桌面助手',
    tools: [{
      name: 'desktop_observe',
      description: '观察桌面',
      parameters: { type: 'object', properties: {} },
      execute: () => ({
        __pageAgentContent: true,
        content: [
          { type: 'text', text: '当前桌面' },
          { type: 'image', data: 'QUJD', mimeType: 'image/jpeg' },
        ],
      }),
    }],
  })
  const tool = state.created.customTools[0]
  let result
  state.promptHook = async () => {
    result = await tool.execute('call-1', {}, undefined)
  }
  await handle.prompt('看看屏幕')
  assert.deepEqual(result, {
    content: [
      { type: 'text', text: '当前桌面' },
      { type: 'image', data: 'QUJD', mimeType: 'image/jpeg' },
    ],
    details: {},
  })
  await handle.dispose()
})

test('图片工具结果拒绝非图片 MIME 和不合法 Base64', async () => {
  const { sdk, state } = fakeSdk()
  const handle = await createPiAgentSession(sdk, {
    baseUrl: 'http://127.0.0.1:1234', apiKey: 'k', model: 'vision-model', prompt: '桌面助手',
    tools: [{
      name: 'bad_image', description: 'bad', parameters: { type: 'object', properties: {} },
      execute: () => ({
        __pageAgentContent: true,
        content: [{ type: 'image', data: 'not base64!', mimeType: 'text/html' }],
      }),
    }],
  })
  const tool = state.created.customTools[0]
  let failure
  state.promptHook = async () => {
    try {
      await tool.execute('call-1', {}, undefined)
    } catch (error) {
      failure = error
    }
  }
  await handle.prompt('检查图片')
  assert.match(failure?.message ?? '', /图片内容无效/)
  await handle.dispose()
})

test('取消信号会中止 Pi 会话，重复 dispose 幂等', async () => {
  const { sdk, state } = fakeSdk()
  const handle = await createPiAgentSession(sdk, {
    baseUrl: 'https://example.com/v1/', apiKey: 'sk', model: 'm', prompt: 'p',
  })
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(() => handle.prompt('hi', { signal: controller.signal }), error => error?.name === 'AbortError')
  assert.equal(state.aborted, true)
  await handle.dispose()
  await handle.dispose()
  assert.equal(state.disposed, 1)
})

test('缺少模型或非 http 地址直接报错', async () => {
  const { sdk } = fakeSdk()
  await assert.rejects(() => createPiAgentSession(sdk, {
    baseUrl: 'http://127.0.0.1', apiKey: 'k', model: ' ', prompt: 'p',
  }), /模型标识/)
  await assert.rejects(() => createPiAgentSession(sdk, {
    baseUrl: 'ftp://example.com', apiKey: 'k', model: 'm', prompt: 'p',
  }), /http/)
})

test('整轮超时会中止 Pi 会话并立即返回明确错误', async () => {
  const { sdk, state } = fakeSdk()
  state.promptImpl = () => new Promise(() => {})
  const handle = await createPiAgentSession(sdk, {
    baseUrl: 'http://127.0.0.1:1234', apiKey: 'k', model: 'm', prompt: 'p', runTimeoutMs: 20,
  })
  const started = Date.now()
  await assert.rejects(() => handle.prompt('会卡住的任务'), /超过 20 毫秒/)
  assert.equal(state.aborted, true)
  assert.ok(Date.now() - started < 1000)
})

test('单轮工具调用超过上限立即停止，后续工具没有执行机会', async () => {
  const { sdk, state } = fakeSdk()
  let executions = 0
  const handle = await createPiAgentSession(sdk, {
    baseUrl: 'http://127.0.0.1:1234', apiKey: 'k', model: 'm', prompt: 'p', maxToolCalls: 2,
    tools: [{
      name: 'loop', description: 'loop', parameters: { type: 'object' },
      execute: () => ({ count: ++executions }),
    }],
  })
  state.promptHook = async () => {
    const tool = state.created.customTools[0]
    for (let index = 0; index < 5; index++) await tool.execute(`call-${index}`, {}, undefined)
  }
  await assert.rejects(() => handle.prompt('循环调用'), /工具调用超过上限 2 次/)
  assert.equal(executions, 2)
  assert.equal(state.aborted, true)
})

test('非法运行上限在创建会话前拒绝，避免把无限循环配置带入运行时', async () => {
  const { sdk, state } = fakeSdk()
  await assert.rejects(() => createPiAgentSession(sdk, {
    baseUrl: 'http://127.0.0.1:1234', apiKey: 'k', model: 'm', prompt: 'p', runTimeoutMs: 0,
  }), /运行时限/)
  await assert.rejects(() => createPiAgentSession(sdk, {
    baseUrl: 'http://127.0.0.1:1234', apiKey: 'k', model: 'm', prompt: 'p', maxToolCalls: 501,
  }), /工具调用上限/)
  assert.equal(state.created, undefined)
})

test('用户图片通过 Pi 官方 images 选项进入视觉模型', async () => {
  const { sdk, state } = fakeSdk()
  const handle = await createPiAgentSession(sdk, {
    baseUrl: 'http://127.0.0.1:1234',
    apiKey: 'k',
    model: 'vision-model',
    prompt: '看图助手',
  })
  const images = [{ data: 'QUJD', mimeType: 'image/png' }]
  await handle.prompt('看这张图', { images })
  assert.deepEqual(state.lastPromptOptions, { images })
  await handle.dispose()
})
