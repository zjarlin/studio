import { expect, test } from 'bun:test'
import { PiAgentRuntime } from '../backend/service/pi-agent-runtime.ts'
import type { PiAgentSessionConfig, PiAgentSessionHandle } from '../backend/service/pi-agent-session.ts'

interface FixtureOptions {
  readonly settings?: { readonly baseUrl: string; readonly encryptedApiKey: string } | null
  readonly decrypt?: (value: string) => Promise<string>
  readonly definition?: { readonly modelCode: string; readonly instructions: string } | null
}

function fixture(options: FixtureOptions) {
  const calls = { settings: 0, decrypt: 0, definition: 0, opened: [] as PiAgentSessionConfig[] }
  const store = {
    async settings() {
      calls.settings += 1
      return options.settings ?? null
    },
    async enabledDefinition() {
      calls.definition += 1
      return options.definition ?? null
    },
  }
  const cipher = {
    async decrypt(value: string) {
      calls.decrypt += 1
      if (options.decrypt !== undefined) return options.decrypt(value)
      return `plain:${value}`
    },
  }
  const handle: PiAgentSessionHandle = {
    async prompt() { return '' },
    async dispose() {},
  }
  const runtime = new PiAgentRuntime(
    store as never,
    cipher as never,
    async (config) => {
      calls.opened.push(config)
      return handle
    },
  )
  return { runtime, calls }
}

test('每次 open 都从运行时设置读取 Base URL 与 API Key，保存后立即生效', async () => {
  let current = { baseUrl: 'https://runtime.example', encryptedApiKey: 'cipher-1' }
  const { runtime, calls } = fixture({
    get settings() { return current },
    decrypt: async (value) => `plain:${value}`,
  })

  await runtime.open({ model: 'model-1' })
  current = { baseUrl: 'https://changed.example', encryptedApiKey: 'cipher-2' }
  await runtime.open({ model: 'model-2' })

  expect(calls.settings).toBe(2)
  expect(calls.decrypt).toBe(2)
  expect(calls.opened[0]).toMatchObject({ baseUrl: 'https://runtime.example', apiKey: 'plain:cipher-1', model: 'model-1' })
  expect(calls.opened[1]).toMatchObject({ baseUrl: 'https://changed.example', apiKey: 'plain:cipher-2', model: 'model-2' })
})

test('模型优先级为请求覆盖优先于智能体定义，提示词仍拼接定义指令', async () => {
  const { runtime, calls } = fixture({
    settings: { baseUrl: 'https://runtime.example', encryptedApiKey: 'cipher' },
    definition: { modelCode: 'definition-model', instructions: '定义指令' },
  })

  await runtime.open({ agentCode: 'page:notice', prompt: '页面提示词', model: '  request-model  ' })
  expect(calls.opened[0]).toMatchObject({ model: 'request-model', prompt: '页面提示词\n\n定义指令' })

  await runtime.open({ agentCode: 'page:notice', prompt: '页面提示词' })
  expect(calls.opened[1]).toMatchObject({ model: 'definition-model', prompt: '页面提示词\n\n定义指令' })
})

test('缺少运行时设置或密钥无法解密时直接提示到页面助手设置', async () => {
  const empty = fixture({ settings: null })
  await expect(empty.runtime.open({ model: 'm' })).rejects.toThrow(/缺少 Base URL、API Key.*页面助手「设置」/)

  const noUrl = fixture({ settings: { baseUrl: ' ', encryptedApiKey: 'cipher' } })
  await expect(noUrl.runtime.open({ model: 'm' })).rejects.toThrow(/缺少 Base URL/)

  const broken = fixture({
    settings: { baseUrl: 'https://runtime.example', encryptedApiKey: 'broken' },
    decrypt: async () => { throw new Error('bad cipher') },
  })
  await expect(broken.runtime.open({ model: 'm' })).rejects.toThrow('已保存的 API Key 无法解密，请在页面助手「设置」中重新保存')
})
