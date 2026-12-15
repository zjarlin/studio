import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createPiAgentSession } from '../backend/service/pi-agent-session.ts'

function fakeSdk(overrides = {}) {
  const state = { created: undefined, runtimeKey: undefined, loaderOptions: undefined, disposed: 0 }
  let deliver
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
          async prompt(text) {
            state.lastPrompt = text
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
  const result = await tool.execute('call-1', { id: 1 }, undefined)
  assert.deepEqual(result, { content: [{ type: 'text', text: '{"args":{"id":1}}' }], details: {} })

  // 模型配置落在临时目录，文件里不写真实 Key。
  const models = JSON.parse(readFileSync(`${state.created.agentDir}/models.json`, 'utf8'))
  assert.equal(models.providers.studio.baseUrl, 'http://127.0.0.1:1234/v1')
  assert.equal(models.providers.studio.apiKey, 'runtime')
  assert.equal(models.providers.studio.models[0].id, 'demo-model')

  const chunks = []
  const text = await handle.prompt('查看公告', { onText: (delta) => chunks.push(delta) })
  assert.equal(text, '你好，我在。')
  assert.deepEqual(chunks, ['你好，', '我在。'])
  assert.equal(state.lastPrompt, '查看公告')

  await handle.dispose()
  assert.equal(state.disposed, 1)
})

test('取消信号会中止 Pi 会话，重复 dispose 幂等', async () => {
  const { sdk, state } = fakeSdk()
  const handle = await createPiAgentSession(sdk, {
    baseUrl: 'https://example.com/v1/', apiKey: 'sk', model: 'm', prompt: 'p',
  })
  const controller = new AbortController()
  controller.abort()
  await handle.prompt('hi', { signal: controller.signal })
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
